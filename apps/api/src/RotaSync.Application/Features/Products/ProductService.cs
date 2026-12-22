using System.Text.Json;
using FluentValidation;
using RotaSync.Application.Common.Abstractions.Authentication;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Application.Common.Models;
using RotaSync.Application.Features.Products.DTOs;
using RotaSync.Domain.Auditing.Entities;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Products.Entities;

namespace RotaSync.Application.Features.Products;

public sealed class ProductService(
    IProductRepository productRepository,
    IAuditLogRepository auditLogRepository,
    IUnitOfWork unitOfWork,
    ICurrentUser currentUser,
    TimeProvider timeProvider,
    IValidator<CreateProductRequest> createValidator,
    IValidator<UpdateProductRequest> updateValidator,
    IValidator<AdjustStockRequest> adjustStockValidator) : IProductService
{
    public async Task<PagedResult<ProductDto>> GetPagedAsync(
        string? search,
        bool? onlyActive,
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

        var (items, totalCount) = await productRepository.GetPagedAsync(search, onlyActive, page, pageSize, ct);
        var dtos = items.Select(ToDto).ToList();

        return new PagedResult<ProductDto>(dtos, page, pageSize, totalCount);
    }

    public async Task<ProductDto> GetByIdAsync(Guid id, CancellationToken ct = default)
    {
        var product = await productRepository.GetByIdAsync(id, ct)
            ?? throw new NotFoundException($"Product '{id}' was not found.");

        return ToDto(product);
    }

    public async Task<ProductDto> CreateAsync(CreateProductRequest request, CancellationToken ct = default)
    {
        await createValidator.ValidateAndThrowAsync(request, ct);

        var normalizedSku = Product.NormalizeSku(request.Sku);
        if (await productRepository.ExistsBySkuAsync(normalizedSku, excludeId: null, ct))
        {
            throw new ConflictException($"A product with SKU '{normalizedSku}' already exists.");
        }

        var initialStockQty = string.Equals(currentUser.Role, "Seller", StringComparison.OrdinalIgnoreCase)
            ? 0
            : request.StockQty;

        var product = Product.Create(
            normalizedSku,
            request.Name,
            request.Price,
            initialStockQty,
            request.IsActive);

        await productRepository.AddAsync(product, ct);
        await unitOfWork.SaveChangesAsync(ct);

        return ToDto(product);
    }

    public async Task<ProductDto> UpdateAsync(Guid id, UpdateProductRequest request, CancellationToken ct = default)
    {
        await updateValidator.ValidateAndThrowAsync(request, ct);

        var product = await productRepository.GetByIdAsync(id, ct)
            ?? throw new NotFoundException($"Product '{id}' was not found.");

        EnsureVersionMatches(product, request.Version);

        var normalizedSku = Product.NormalizeSku(request.Sku);
        if (await productRepository.ExistsBySkuAsync(normalizedSku, excludeId: id, ct))
        {
            throw new ConflictException($"A product with SKU '{normalizedSku}' already exists.");
        }

        product.Update(normalizedSku, request.Name, request.Price, request.IsActive);
        await unitOfWork.SaveChangesAsync(ct);

        return ToDto(product);
    }

    public async Task DeleteAsync(Guid id, CancellationToken ct = default)
    {
        var product = await productRepository.GetByIdAsync(id, ct)
            ?? throw new NotFoundException($"Product '{id}' was not found.");

        product.MarkAsDeleted(timeProvider.GetUtcNow().UtcDateTime);
        await unitOfWork.SaveChangesAsync(ct);
    }

    public async Task<ProductDto> AdjustStockAsync(Guid id, AdjustStockRequest request, CancellationToken ct = default)
    {
        await adjustStockValidator.ValidateAndThrowAsync(request, ct);

        return await unitOfWork.ExecuteInTransactionAsync(async token =>
        {
            var product = await productRepository.GetByIdAsync(id, token)
                ?? throw new NotFoundException($"Product '{id}' was not found.");

            EnsureVersionMatches(product, request.Version);

            var beforeJson = JsonSerializer.Serialize(new
            {
                stockQty = product.StockQty,
                version = product.Version
            });

            product.AdjustStock(request.Delta);

            var trimmedReason = request.Reason.Trim();
            var afterJson = JsonSerializer.Serialize(new
            {
                stockQty = product.StockQty,
                delta = request.Delta,
                reason = trimmedReason
            });

            var auditLog = AuditLog.Create(
                currentUser.UserId ?? Guid.Empty,
                "Product",
                product.Id,
                "StockAdjustment",
                beforeJson,
                afterJson,
                timeProvider.GetUtcNow().UtcDateTime);

            await auditLogRepository.AddAsync(auditLog, token);
            await unitOfWork.SaveChangesAsync(token);

            return ToDto(product);
        }, ct);
    }

    private static void EnsureVersionMatches(Product product, uint? expectedVersion)
    {
        if (expectedVersion.HasValue && expectedVersion.Value != product.Version)
        {
            throw new ConflictException(
                "The product was modified by another user. Please refresh and try again.",
                ConflictCodes.VersionConflict);
        }
    }

    internal static ProductDto ToDto(Product product) =>
        new(
            product.Id,
            product.Sku,
            product.Name,
            product.Price,
            product.StockQty,
            product.IsActive,
            product.CreatedAt,
            product.UpdatedAt,
            product.Version);
}
