using System.Text.Json;
using FluentValidation;
using RotaSync.Application.Common.Abstractions.Authentication;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Application.Common.Models;
using RotaSync.Application.Features.Orders.DTOs;
using RotaSync.Domain.Auditing.Entities;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Orders.Entities;
using RotaSync.Domain.Orders.Enums;
using RotaSync.Domain.Orders.Services;
using RotaSync.Domain.Products.Entities;

namespace RotaSync.Application.Features.Orders;

public sealed class OrderService(
    IOrderRepository orderRepository,
    ICustomerRepository customerRepository,
    IProductRepository productRepository,
    IUserRepository userRepository,
    IAuditLogRepository auditLogRepository,
    IUnitOfWork unitOfWork,
    StockDomainService stockDomainService,
    ICurrentUser currentUser,
    TimeProvider timeProvider,
    IValidator<CreateOrderRequest> createValidator,
    IValidator<UpdateOrderRequest> updateValidator) : IOrderService
{
    private const string SellerRole = "Seller";

    public async Task<CreateOrderResult> CreateAsync(CreateOrderRequest request, CancellationToken ct = default)
    {
        await createValidator.ValidateAndThrowAsync(request, ct);

        var sellerId = currentUser.UserId
            ?? throw new UnauthorizedException("Authenticated user is required.");

        var existing = await orderRepository.GetBySellerAndClientRequestIdIncludingDeletedAsync(
            sellerId,
            request.ClientRequestId,
            ct);
        if (existing is not null)
        {
            if (existing.IsDeleted)
            {
                throw new ConflictException(
                    "This order request was previously deleted and cannot be recreated.",
                    ConflictCodes.OrderDeleted);
            }

            var existingDto = await MapToDtoAsync(existing, ct);
            return new CreateOrderResult(existingDto, IsCreated: false);
        }

        var customer = await customerRepository.GetByIdAsync(request.CustomerId, ct)
            ?? throw new DomainException($"Customer '{request.CustomerId}' was not found or is unavailable.");

        var productsById = new Dictionary<Guid, Product>(request.Items.Count);
        foreach (var item in request.Items)
        {
            var product = await productRepository.GetByIdAsync(item.ProductId, ct);
            if (product is null || !product.IsActive)
            {
                throw new DomainException($"Product '{item.ProductId}' was not found or is inactive.");
            }

            productsById[product.Id] = product;
        }

        var nowUtc = timeProvider.GetUtcNow().UtcDateTime;
        var order = Order.Create(
            request.ClientRequestId,
            customer.Id,
            sellerId,
            request.CreatedAtDevice,
            nowUtc,
            request.Notes);

        foreach (var item in request.Items)
        {
            var product = productsById[item.ProductId];
            order.AddItem(product.Id, item.Quantity, product.Price);
        }

        try
        {
            await unitOfWork.ExecuteInTransactionAsync(async token =>
            {
                var nextNumber = await orderRepository.NextOrderNumberAsync(token);
                order.AssignNumber(nextNumber);
                await orderRepository.AddAsync(order, token);
                await unitOfWork.SaveChangesAsync(token);
                return order;
            }, ct);
        }
        catch (ConflictException)
        {
            var raceExisting = await orderRepository.GetBySellerAndClientRequestIdIncludingDeletedAsync(
                sellerId,
                request.ClientRequestId,
                ct);

            if (raceExisting is not null)
            {
                if (raceExisting.IsDeleted)
                {
                    throw new ConflictException(
                        "This order request was previously deleted and cannot be recreated.",
                        ConflictCodes.OrderDeleted);
                }

                var raceDto = await MapToDtoAsync(raceExisting, ct);
                return new CreateOrderResult(raceDto, IsCreated: false);
            }

            throw;
        }

        var seller = await userRepository.GetByIdAsync(sellerId, ct);
        var createdDto = BuildOrderDto(
            order,
            customer.Name,
            seller?.Name ?? string.Empty,
            productsById);

        return new CreateOrderResult(createdDto, IsCreated: true);
    }

    public async Task<PagedResult<OrderDto>> GetPagedAsync(
        OrderStatus? status,
        DateOnly? from,
        DateOnly? to,
        Guid? sellerId,
        int page,
        int pageSize,
        CancellationToken ct = default)
    {
        if (page < 1)
        {
            throw new DomainException("Page must be greater than or equal to 1.");
        }

        if (pageSize is < 1 or > 100)
        {
            throw new DomainException("PageSize must be between 1 and 100.");
        }

        if (from.HasValue && to.HasValue && from.Value > to.Value)
        {
            throw new DomainException("Start date cannot be greater than end date.");
        }

        var effectiveSellerId = IsSeller() ? currentUser.UserId : sellerId;

        DateTime? fromUtc = from.HasValue
            ? DateTime.SpecifyKind(from.Value.ToDateTime(TimeOnly.MinValue), DateTimeKind.Utc)
            : null;
        DateTime? toExclusiveUtc = to.HasValue
            ? DateTime.SpecifyKind(to.Value.AddDays(1).ToDateTime(TimeOnly.MinValue), DateTimeKind.Utc)
            : null;

        var (items, totalCount) = await orderRepository.GetPagedAsync(
            status,
            fromUtc,
            toExclusiveUtc,
            effectiveSellerId,
            page,
            pageSize,
            ct);

        var customerNames = new Dictionary<Guid, string>();
        var sellerNames = new Dictionary<Guid, string>();
        var productsCache = new Dictionary<Guid, Product?>();
        var dtos = new List<OrderDto>(items.Count);

        foreach (var order in items)
        {
            dtos.Add(await MapToDtoAsync(order, ct, customerNames, sellerNames, productsCache));
        }

        return new PagedResult<OrderDto>(dtos, page, pageSize, totalCount);
    }

    public async Task<OrderDto> GetByIdAsync(Guid id, CancellationToken ct = default)
    {
        var order = await orderRepository.GetByIdAsync(id, includeItems: true, ct)
            ?? throw new NotFoundException($"Order '{id}' was not found.");

        if (IsSeller() && order.SellerId != currentUser.UserId)
        {
            throw new ForbiddenException("You do not have permission to access this order.");
        }

        return await MapToDtoAsync(order, ct);
    }

    public async Task<OrderDto> UpdateAsync(Guid id, UpdateOrderRequest request, CancellationToken ct = default)
    {
        await updateValidator.ValidateAndThrowAsync(request, ct);

        return await unitOfWork.ExecuteInTransactionAsync(async token =>
        {
            var order = await orderRepository.GetByIdAsync(id, includeItems: true, token)
                ?? throw new NotFoundException($"Order '{id}' was not found.");

            if (IsSeller() && order.SellerId != currentUser.UserId)
            {
                throw new ForbiddenException("You do not have permission to update this order.");
            }

            if (order.Status != OrderStatus.Pending)
            {
                throw new ConflictException(
                    $"Order cannot be updated from status '{order.Status}'.",
                    ConflictCodes.InvalidOrderTransition);
            }

            if (order.Version != request.Version)
            {
                throw new ConflictException(
                    "The order was modified by another user. Please refresh and try again.",
                    ConflictCodes.VersionConflict);
            }

            var customer = await customerRepository.GetByIdAsync(request.CustomerId, token)
                ?? throw new DomainException($"Customer '{request.CustomerId}' was not found or is unavailable.");

            var productsById = new Dictionary<Guid, Product>(request.Items.Count);
            var newItems = new List<(Guid ProductId, int Quantity, decimal UnitPrice)>(request.Items.Count);
            foreach (var item in request.Items)
            {
                var product = await productRepository.GetByIdAsync(item.ProductId, token);
                if (product is null || !product.IsActive)
                {
                    throw new DomainException($"Product '{item.ProductId}' was not found or is inactive.");
                }

                productsById[product.Id] = product;
                newItems.Add((product.Id, item.Quantity, product.Price));
            }

            var beforeJson = JsonSerializer.Serialize(new
            {
                customerId = order.CustomerId,
                notes = order.Notes,
                total = order.Total,
                version = order.Version,
                items = order.Items.Select(i => new { productId = i.ProductId, quantity = i.Quantity, unitPrice = i.UnitPrice }).ToList()
            });

            var nowUtc = timeProvider.GetUtcNow().UtcDateTime;
            orderRepository.RemoveItems(order.Items.ToList());
            orderRepository.SetExpectedVersion(order, request.Version);
            order.UpdatePending(customer.Id, request.Notes, newItems, nowUtc);

            var afterJson = JsonSerializer.Serialize(new
            {
                customerId = order.CustomerId,
                notes = order.Notes,
                total = order.Total,
                items = order.Items.Select(i => new { productId = i.ProductId, quantity = i.Quantity, unitPrice = i.UnitPrice }).ToList()
            });

            var auditLog = AuditLog.Create(
                currentUser.UserId ?? Guid.Empty,
                "Order",
                order.Id,
                "OrderUpdated",
                beforeJson,
                afterJson,
                nowUtc);

            await auditLogRepository.AddAsync(auditLog, token);
            await unitOfWork.SaveChangesAsync(token);

            var productsCache = productsById.ToDictionary(kvp => kvp.Key, kvp => (Product?)kvp.Value);
            return await MapToDtoAsync(order, token, productsCache: productsCache);
        }, ct);
    }

    public async Task DeleteAsync(Guid id, uint version, CancellationToken ct = default)
    {
        await unitOfWork.ExecuteInTransactionAsync(async token =>
        {
            var order = await orderRepository.GetByIdAsync(id, includeItems: false, token)
                ?? throw new NotFoundException($"Order '{id}' was not found.");

            if (IsSeller() && order.SellerId != currentUser.UserId)
            {
                throw new ForbiddenException("You do not have permission to delete this order.");
            }

            if (order.Status != OrderStatus.Pending)
            {
                throw new ConflictException(
                    $"Order cannot be deleted from status '{order.Status}'.",
                    ConflictCodes.InvalidOrderTransition);
            }

            if (order.Version != version)
            {
                throw new ConflictException(
                    "The order was modified by another user. Please refresh and try again.",
                    ConflictCodes.VersionConflict);
            }

            var beforeJson = JsonSerializer.Serialize(new
            {
                status = order.Status.ToString(),
                total = order.Total,
                version = order.Version,
                isDeleted = order.IsDeleted
            });

            var nowUtc = timeProvider.GetUtcNow().UtcDateTime;
            orderRepository.SetExpectedVersion(order, version);
            order.MarkAsDeleted(nowUtc);

            var afterJson = JsonSerializer.Serialize(new
            {
                status = order.Status.ToString(),
                total = order.Total,
                isDeleted = order.IsDeleted
            });

            var auditLog = AuditLog.Create(
                currentUser.UserId ?? Guid.Empty,
                "Order",
                order.Id,
                "OrderDeleted",
                beforeJson,
                afterJson,
                nowUtc);

            await auditLogRepository.AddAsync(auditLog, token);
            await unitOfWork.SaveChangesAsync(token);
            return true;
        }, ct);
    }

    public Task<OrderDto> ApproveAsync(Guid id, OrderTransitionRequest request, CancellationToken ct = default) =>
        TransitionAsync(id, request, "Approve", async (order, products, _) =>
        {
            order.Approve();
            stockDomainService.DebitForOrder(order, products);
            await Task.CompletedTask;
        }, requiresProducts: true, ct);

    public Task<OrderDto> InvoiceAsync(Guid id, OrderTransitionRequest request, CancellationToken ct = default) =>
        TransitionAsync(id, request, "Invoice", (order, _, _) =>
        {
            order.Invoice();
            return Task.CompletedTask;
        }, requiresProducts: false, ct);

    public Task<OrderDto> CancelAsync(Guid id, OrderTransitionRequest request, CancellationToken ct = default) =>
        TransitionAsync(id, request, "Cancel", (order, products, previousStatus) =>
        {
            order.Cancel();
            if (previousStatus is OrderStatus.Approved or OrderStatus.Invoiced)
            {
                stockDomainService.RestoreForOrder(order, products);
            }

            return Task.CompletedTask;
        }, requiresProducts: true, ct);

    private async Task<OrderDto> TransitionAsync(
        Guid id,
        OrderTransitionRequest request,
        string action,
        Func<Order, IReadOnlyDictionary<Guid, Product>, OrderStatus, Task> applyTransition,
        bool requiresProducts,
        CancellationToken ct)
    {
        return await unitOfWork.ExecuteInTransactionAsync(async token =>
        {
            var order = await orderRepository.GetByIdAsync(id, includeItems: true, token)
                ?? throw new NotFoundException($"Order '{id}' was not found.");

            if (request.Version.HasValue && request.Version.Value != order.Version)
            {
                throw new ConflictException(
                    "The order was modified by another user. Please refresh and try again.",
                    ConflictCodes.VersionConflict);
            }

            var previousStatus = order.Status;
            var beforeJson = JsonSerializer.Serialize(new
            {
                status = previousStatus.ToString(),
                total = order.Total,
                version = order.Version
            });

            var products = new Dictionary<Guid, Product>();
            if (requiresProducts)
            {
                foreach (var item in order.Items)
                {
                    if (products.ContainsKey(item.ProductId))
                    {
                        continue;
                    }

                    var product = await productRepository.GetByIdAsync(item.ProductId, token);
                    if (product is not null)
                    {
                        products[product.Id] = product;
                    }
                }
            }

            await applyTransition(order, products, previousStatus);

            var afterJson = JsonSerializer.Serialize(new
            {
                status = order.Status.ToString(),
                total = order.Total
            });

            var auditLog = AuditLog.Create(
                currentUser.UserId ?? Guid.Empty,
                "Order",
                order.Id,
                action,
                beforeJson,
                afterJson,
                timeProvider.GetUtcNow().UtcDateTime);

            await auditLogRepository.AddAsync(auditLog, token);
            await unitOfWork.SaveChangesAsync(token);

            var productsCache = products.ToDictionary(kvp => kvp.Key, kvp => (Product?)kvp.Value);
            return await MapToDtoAsync(order, token, productsCache: productsCache);
        }, ct);
    }

    private async Task<OrderDto> MapToDtoAsync(
        Order order,
        CancellationToken ct,
        Dictionary<Guid, string>? customerNames = null,
        Dictionary<Guid, string>? sellerNames = null,
        Dictionary<Guid, Product?>? productsCache = null)
    {
        customerNames ??= [];
        sellerNames ??= [];
        productsCache ??= [];

        if (!customerNames.TryGetValue(order.CustomerId, out var customerName))
        {
            var customer = await customerRepository.GetByIdAsync(order.CustomerId, ct);
            customerName = customer?.Name ?? string.Empty;
            customerNames[order.CustomerId] = customerName;
        }

        if (!sellerNames.TryGetValue(order.SellerId, out var sellerName))
        {
            var seller = await userRepository.GetByIdAsync(order.SellerId, ct);
            sellerName = seller?.Name ?? string.Empty;
            sellerNames[order.SellerId] = sellerName;
        }

        var nonNullProducts = new Dictionary<Guid, Product>(order.Items.Count);
        foreach (var item in order.Items)
        {
            if (!productsCache.TryGetValue(item.ProductId, out var product))
            {
                product = await productRepository.GetByIdAsync(item.ProductId, ct);
                productsCache[item.ProductId] = product;
            }

            if (product is not null)
            {
                nonNullProducts[item.ProductId] = product;
            }
        }

        return BuildOrderDto(order, customerName, sellerName, nonNullProducts);
    }

    private static OrderDto BuildOrderDto(
        Order order,
        string customerName,
        string sellerName,
        IReadOnlyDictionary<Guid, Product> productsById)
    {
        var itemDtos = order.Items
            .Select(item =>
            {
                productsById.TryGetValue(item.ProductId, out var product);
                return new OrderItemDto(
                    item.Id,
                    item.ProductId,
                    product?.Sku ?? string.Empty,
                    product?.Name ?? string.Empty,
                    item.Quantity,
                    item.UnitPrice,
                    item.Total);
            })
            .ToList();

        return new OrderDto(
            order.Id,
            order.Number,
            order.ClientRequestId,
            order.CustomerId,
            customerName,
            order.SellerId,
            sellerName,
            order.Status.ToString(),
            order.Notes,
            order.Total,
            order.CreatedAtDevice,
            order.SyncedAt,
            order.CreatedAt,
            order.Version,
            itemDtos);
    }

    private bool IsSeller() =>
        string.Equals(currentUser.Role, SellerRole, StringComparison.OrdinalIgnoreCase);
}
