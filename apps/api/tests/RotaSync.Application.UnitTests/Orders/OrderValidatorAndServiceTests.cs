using FluentAssertions;
using Moq;
using RotaSync.Application.Common.Abstractions.Authentication;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Application.Features.Dashboard;
using RotaSync.Application.Features.Dashboard.DTOs;
using RotaSync.Application.Features.Orders;
using RotaSync.Application.Features.Orders.DTOs;
using RotaSync.Application.Features.Orders.Validators;
using RotaSync.Application.UnitTests.Common;
using RotaSync.Domain.Auditing.Entities;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Customers.Entities;
using RotaSync.Domain.Orders.Entities;
using RotaSync.Domain.Orders.Enums;
using RotaSync.Domain.Orders.Services;
using RotaSync.Domain.Products.Entities;
using RotaSync.Domain.Users.Entities;
using RotaSync.Domain.Users.Enums;

namespace RotaSync.Application.UnitTests.Orders;

public class OrderValidatorAndServiceTests
{
    private readonly Mock<IOrderRepository> _orderRepository = new();
    private readonly Mock<ICustomerRepository> _customerRepository = new();
    private readonly Mock<IProductRepository> _productRepository = new();
    private readonly Mock<IUserRepository> _userRepository = new();
    private readonly Mock<IAuditLogRepository> _auditLogRepository = new();
    private readonly Mock<IUnitOfWork> _unitOfWork = new();
    private readonly Mock<ICurrentUser> _currentUser = new();
    private readonly MutableTimeProvider _timeProvider = new(new DateTimeOffset(2026, 12, 22, 10, 0, 0, TimeSpan.Zero));
    private readonly CreateOrderRequestValidator _createValidator = new();
    private readonly UpdateOrderRequestValidator _updateValidator = new();
    private readonly StockDomainService _stockDomainService = new();
    private readonly OrderService _sut;
    private readonly Guid _sellerId = Guid.NewGuid();

    public OrderValidatorAndServiceTests()
    {
        _currentUser.SetupGet(u => u.UserId).Returns(_sellerId);
        _currentUser.SetupGet(u => u.Role).Returns("Admin");

        _unitOfWork
            .Setup(u => u.ExecuteInTransactionAsync(It.IsAny<Func<CancellationToken, Task<Order>>>(), It.IsAny<CancellationToken>()))
            .Returns((Func<CancellationToken, Task<Order>> op, CancellationToken ct) => op(ct));

        _unitOfWork
            .Setup(u => u.ExecuteInTransactionAsync(It.IsAny<Func<CancellationToken, Task<OrderDto>>>(), It.IsAny<CancellationToken>()))
            .Returns((Func<CancellationToken, Task<OrderDto>> op, CancellationToken ct) => op(ct));

        _unitOfWork
            .Setup(u => u.ExecuteInTransactionAsync(It.IsAny<Func<CancellationToken, Task<bool>>>(), It.IsAny<CancellationToken>()))
            .Returns((Func<CancellationToken, Task<bool>> op, CancellationToken ct) => op(ct));

        _sut = new OrderService(
            _orderRepository.Object,
            _customerRepository.Object,
            _productRepository.Object,
            _userRepository.Object,
            _auditLogRepository.Object,
            _unitOfWork.Object,
            _stockDomainService,
            _currentUser.Object,
            _timeProvider,
            _createValidator,
            _updateValidator);
    }

    [Fact]
    public void CreateValidator_ShouldRejectEmptyItemsDuplicatesAndInvalidQuantities()
    {
        var dupId = Guid.NewGuid();
        var emptyRequest = new CreateOrderRequest(Guid.NewGuid(), Guid.NewGuid(), DateTime.UtcNow, new string('x', 501), []);
        var dupRequest = new CreateOrderRequest(
            Guid.NewGuid(),
            Guid.NewGuid(),
            DateTime.UtcNow,
            null,
            [new CreateOrderItemRequest(dupId, 0), new CreateOrderItemRequest(dupId, 10000)]);

        _createValidator.Validate(emptyRequest).IsValid.Should().BeFalse();
        var dupResult = _createValidator.Validate(dupRequest);
        dupResult.IsValid.Should().BeFalse();
        dupResult.Errors.Should().Contain(e => e.ErrorMessage.Contains("duplicate"));
    }

    [Fact]
    public async Task CreateAsync_WhenValid_ShouldUseServerPricesAndReturnIsCreatedTrue()
    {
        var customer = Customer.Create("Mercado Central", "11222333000181", "a@b.com", "11999999999", "São Paulo", "SP");
        var product = Product.Create("SKU-1", "Café", 25.50m, 50);
        var seller = User.Create("Vendedor", "seller@rotasync.dev", "hash", UserRole.Seller);
        _currentUser.SetupGet(u => u.UserId).Returns(seller.Id);

        _orderRepository
            .Setup(r => r.GetBySellerAndClientRequestIdIncludingDeletedAsync(seller.Id, It.IsAny<Guid>(), It.IsAny<CancellationToken>()))
            .ReturnsAsync((Order?)null);
        _customerRepository.Setup(r => r.GetByIdAsync(customer.Id, It.IsAny<CancellationToken>())).ReturnsAsync(customer);
        _productRepository.Setup(r => r.GetByIdAsync(product.Id, It.IsAny<CancellationToken>())).ReturnsAsync(product);
        _userRepository.Setup(r => r.GetByIdAsync(seller.Id, It.IsAny<CancellationToken>())).ReturnsAsync(seller);
        _orderRepository.Setup(r => r.NextOrderNumberAsync(It.IsAny<CancellationToken>())).ReturnsAsync(1001);

        var request = new CreateOrderRequest(
            Guid.NewGuid(),
            customer.Id,
            DateTime.UtcNow,
            "Pedido teste",
            [new CreateOrderItemRequest(product.Id, 2)]);

        var result = await _sut.CreateAsync(request);

        result.IsCreated.Should().BeTrue();
        result.Order.Number.Should().Be(1001);
        result.Order.Status.Should().Be("Pending");
        result.Order.Total.Should().Be(51.00m);
        product.StockQty.Should().Be(50);
    }

    [Fact]
    public async Task CreateAsync_WhenAlreadyExists_ShouldReturnExistingOrderWithIsCreatedFalse()
    {
        var clientRequestId = Guid.NewGuid();
        var existing = Order.Create(clientRequestId, Guid.NewGuid(), _sellerId, DateTime.UtcNow, DateTime.UtcNow);
        existing.AssignNumber(1005);

        _orderRepository
            .Setup(r => r.GetBySellerAndClientRequestIdIncludingDeletedAsync(_sellerId, clientRequestId, It.IsAny<CancellationToken>()))
            .ReturnsAsync(existing);

        var result = await _sut.CreateAsync(new CreateOrderRequest(
            clientRequestId,
            existing.CustomerId,
            DateTime.UtcNow,
            null,
            [new CreateOrderItemRequest(Guid.NewGuid(), 1)]));

        result.IsCreated.Should().BeFalse();
        result.Order.Number.Should().Be(1005);
        _orderRepository.Verify(r => r.AddAsync(It.IsAny<Order>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task CreateAsync_WhenParallelRaceThrowsConflict_ShouldRereadAndReturnIsCreatedFalse()
    {
        var clientRequestId = Guid.NewGuid();
        var customer = Customer.Create("Mercado Central", "11222333000181", "a@b.com", "11999999999", "São Paulo", "SP");
        var product = Product.Create("SKU-1", "Café", 10m, 50);
        var winner = Order.Create(clientRequestId, customer.Id, _sellerId, DateTime.UtcNow, DateTime.UtcNow);
        winner.AssignNumber(1009);

        _orderRepository
            .SetupSequence(r => r.GetBySellerAndClientRequestIdIncludingDeletedAsync(_sellerId, clientRequestId, It.IsAny<CancellationToken>()))
            .ReturnsAsync((Order?)null)
            .ReturnsAsync(winner);
        _customerRepository.Setup(r => r.GetByIdAsync(customer.Id, It.IsAny<CancellationToken>())).ReturnsAsync(customer);
        _productRepository.Setup(r => r.GetByIdAsync(product.Id, It.IsAny<CancellationToken>())).ReturnsAsync(product);
        _unitOfWork
            .Setup(u => u.ExecuteInTransactionAsync(It.IsAny<Func<CancellationToken, Task<Order>>>(), It.IsAny<CancellationToken>()))
            .ThrowsAsync(new ConflictException("Duplicate key"));

        var result = await _sut.CreateAsync(new CreateOrderRequest(
            clientRequestId,
            customer.Id,
            DateTime.UtcNow,
            null,
            [new CreateOrderItemRequest(product.Id, 1)]));

        result.IsCreated.Should().BeFalse();
        result.Order.Number.Should().Be(1009);
    }

    [Fact]
    public async Task GetPagedAsync_WhenSellerRequestsAnotherSellerId_ShouldForceOwnSellerId()
    {
        _currentUser.SetupGet(u => u.Role).Returns("Seller");
        _orderRepository
            .Setup(r => r.GetPagedAsync(null, null, null, _sellerId, 1, 20, It.IsAny<CancellationToken>()))
            .ReturnsAsync((Array.Empty<Order>(), 0));

        await _sut.GetPagedAsync(null, null, null, Guid.NewGuid(), 1, 20);

        _orderRepository.Verify(
            r => r.GetPagedAsync(null, null, null, _sellerId, 1, 20, It.IsAny<CancellationToken>()),
            Times.Once);
    }

    [Fact]
    public async Task GetByIdAsync_WhenSellerAccessesAnotherSellersOrder_ShouldThrowForbiddenException()
    {
        _currentUser.SetupGet(u => u.Role).Returns("Seller");
        var otherOrder = Order.Create(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), DateTime.UtcNow, DateTime.UtcNow);
        _orderRepository.Setup(r => r.GetByIdAsync(otherOrder.Id, true, It.IsAny<CancellationToken>()))
            .ReturnsAsync(otherOrder);

        var act = () => _sut.GetByIdAsync(otherOrder.Id);

        await act.Should().ThrowAsync<ForbiddenException>();
    }

    [Fact]
    public async Task ApproveAsync_ShouldDebitStockAndWriteAuditLog()
    {
        var product = Product.Create("SKU-1", "Café", 10m, 10);
        var order = Order.Create(Guid.NewGuid(), Guid.NewGuid(), _sellerId, DateTime.UtcNow, DateTime.UtcNow);
        order.AddItem(product.Id, 3, product.Price);
        order.SetVersion(5);

        _orderRepository.Setup(r => r.GetByIdAsync(order.Id, true, It.IsAny<CancellationToken>())).ReturnsAsync(order);
        _productRepository.Setup(r => r.GetByIdAsync(product.Id, It.IsAny<CancellationToken>())).ReturnsAsync(product);

        AuditLog? log = null;
        _auditLogRepository
            .Setup(r => r.AddAsync(It.IsAny<AuditLog>(), It.IsAny<CancellationToken>()))
            .Callback<AuditLog, CancellationToken>((a, _) => log = a)
            .Returns(Task.CompletedTask);

        var dto = await _sut.ApproveAsync(order.Id, new OrderTransitionRequest(Version: 5));

        dto.Status.Should().Be("Approved");
        product.StockQty.Should().Be(7);
        log.Should().NotBeNull();
        log!.Entity.Should().Be("Order");
        log.Action.Should().Be("Approve");
    }

    [Fact]
    public async Task DashboardService_WhenFromGreaterThanTo_ShouldThrowDomainException()
    {
        var dashboardRepo = new Mock<IDashboardReadRepository>();
        var sut = new DashboardService(dashboardRepo.Object);

        var act = () => sut.GetSummaryAsync(new DateOnly(2026, 12, 22), new DateOnly(2026, 12, 20));

        await act.Should().ThrowAsync<DomainException>();
        dashboardRepo.Verify(
            r => r.GetSummaryAsync(It.IsAny<DateTime>(), It.IsAny<DateTime>(), It.IsAny<CancellationToken>()),
            Times.Never);
    }

    [Fact]
    public async Task DashboardService_ShouldPassInclusiveUtcBounds()
    {
        var dashboardRepo = new Mock<IDashboardReadRepository>();
        var expected = new DashboardSummaryDto(0m, 0, 0m, [], []);
        var expectedFrom = new DateTime(2026, 12, 1, 0, 0, 0, DateTimeKind.Utc);
        var expectedToExclusive = new DateTime(2026, 12, 23, 0, 0, 0, DateTimeKind.Utc);

        dashboardRepo
            .Setup(r => r.GetSummaryAsync(expectedFrom, expectedToExclusive, It.IsAny<CancellationToken>()))
            .ReturnsAsync(expected);

        var sut = new DashboardService(dashboardRepo.Object);
        var result = await sut.GetSummaryAsync(new DateOnly(2026, 12, 1), new DateOnly(2026, 12, 22));

        result.Should().BeEquivalentTo(expected);
        dashboardRepo.Verify(
            r => r.GetSummaryAsync(expectedFrom, expectedToExclusive, It.IsAny<CancellationToken>()),
            Times.Once);
    }
}
