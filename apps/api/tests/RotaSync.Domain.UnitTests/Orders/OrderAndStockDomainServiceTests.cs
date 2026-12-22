using FluentAssertions;
using RotaSync.Domain.Auditing.Entities;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Orders.Entities;
using RotaSync.Domain.Orders.Enums;
using RotaSync.Domain.Orders.Services;
using RotaSync.Domain.Products.Entities;

namespace RotaSync.Domain.UnitTests.Orders;

public class OrderAndStockDomainServiceTests
{
    private static readonly DateTime NowUtc = new(2026, 12, 22, 12, 0, 0, DateTimeKind.Utc);
    private readonly StockDomainService _stockService = new();

    [Fact]
    public void Create_ShouldInitializePendingOrderWithNormalizedUtcAndNotes()
    {
        var clientRequestId = Guid.NewGuid();
        var customerId = Guid.NewGuid();
        var sellerId = Guid.NewGuid();
        var unspecifiedDeviceTime = new DateTime(2026, 12, 22, 9, 0, 0, DateTimeKind.Unspecified);

        var order = Order.Create(clientRequestId, customerId, sellerId, unspecifiedDeviceTime, NowUtc, "  Entrega manhã  ");

        order.ClientRequestId.Should().Be(clientRequestId);
        order.CustomerId.Should().Be(customerId);
        order.SellerId.Should().Be(sellerId);
        order.Status.Should().Be(OrderStatus.Pending);
        order.Notes.Should().Be("Entrega manhã");
        order.Total.Should().Be(0m);
        order.CreatedAtDevice.Kind.Should().Be(DateTimeKind.Utc);
        order.SyncedAt.Kind.Should().Be(DateTimeKind.Utc);
        order.Items.Should().BeEmpty();
    }

    [Fact]
    public void Create_WhenNotesExceed500Chars_ShouldThrowDomainException()
    {
        var act = () => Order.Create(
            Guid.NewGuid(),
            Guid.NewGuid(),
            Guid.NewGuid(),
            NowUtc,
            NowUtc,
            new string('a', 501));

        act.Should().Throw<DomainException>();
    }

    [Fact]
    public void AddItem_ShouldCalculateLineAndOrderTotals()
    {
        var order = CreateSampleOrder();
        var p1 = Guid.NewGuid();
        var p2 = Guid.NewGuid();

        order.AddItem(p1, 2, 15.50m);
        order.AddItem(p2, 3, 10.00m);

        order.Items.Should().HaveCount(2);
        order.Total.Should().Be(61.00m);
    }

    [Fact]
    public void AddItem_WhenProductAlreadyExists_ShouldThrowDomainException()
    {
        var order = CreateSampleOrder();
        var productId = Guid.NewGuid();
        order.AddItem(productId, 1, 10m);

        var act = () => order.AddItem(productId, 2, 10m);

        act.Should().Throw<DomainException>();
    }

    [Fact]
    public void ValidTransitions_ShouldSucceed()
    {
        var pendingToApproved = CreateSampleOrder();
        pendingToApproved.Approve();
        pendingToApproved.Status.Should().Be(OrderStatus.Approved);

        var pendingToCanceled = CreateSampleOrder();
        pendingToCanceled.Cancel();
        pendingToCanceled.Status.Should().Be(OrderStatus.Canceled);

        var approvedToInvoiced = CreateSampleOrder();
        approvedToInvoiced.Approve();
        approvedToInvoiced.Invoice();
        approvedToInvoiced.Status.Should().Be(OrderStatus.Invoiced);

        var approvedToCanceled = CreateSampleOrder();
        approvedToCanceled.Approve();
        approvedToCanceled.Cancel();
        approvedToCanceled.Status.Should().Be(OrderStatus.Canceled);

        var invoicedToCanceled = CreateSampleOrder();
        invoicedToCanceled.Approve();
        invoicedToCanceled.Invoice();
        invoicedToCanceled.Cancel();
        invoicedToCanceled.Status.Should().Be(OrderStatus.Canceled);
    }

    [Fact]
    public void InvalidTransitions_ShouldThrowConflictExceptionWithInvalidOrderTransitionCode()
    {
        var approved = CreateSampleOrder();
        approved.Approve();

        var invoiced = CreateSampleOrder();
        invoiced.Approve();
        invoiced.Invoice();

        var canceled = CreateSampleOrder();
        canceled.Cancel();

        var pending = CreateSampleOrder();

        var actions = new Action[]
        {
            () => approved.Approve(),
            () => invoiced.Approve(),
            () => canceled.Approve(),
            () => pending.Invoice(),
            () => invoiced.Invoice(),
            () => canceled.Invoice(),
            () => canceled.Cancel()
        };

        foreach (var act in actions)
        {
            act.Should().Throw<ConflictException>()
                .Which.Code.Should().Be(ConflictCodes.InvalidOrderTransition);
        }
    }

    [Fact]
    public void DebitForOrder_WhenSecondItemHasInsufficientStock_ShouldThrowWithoutMutatingFirstItem()
    {
        var p1 = Product.Create("SKU-1", "Produto 1", 10m, 10);
        var p2 = Product.Create("SKU-2", "Produto 2", 20m, 2);
        var order = CreateSampleOrder();
        order.AddItem(p1.Id, 4, p1.Price);
        order.AddItem(p2.Id, 5, p2.Price);
        var products = new Dictionary<Guid, Product> { [p1.Id] = p1, [p2.Id] = p2 };

        var act = () => _stockService.DebitForOrder(order, products);

        act.Should().Throw<ConflictException>()
            .Which.Code.Should().Be(ConflictCodes.InsufficientStock);
        p1.StockQty.Should().Be(10);
        p2.StockQty.Should().Be(2);
    }

    [Fact]
    public void DebitAndRestoreForOrder_ShouldUpdateAllProductsAccurately()
    {
        var p1 = Product.Create("SKU-1", "Produto 1", 10m, 10);
        var p2 = Product.Create("SKU-2", "Produto 2", 20m, 5);
        var order = CreateSampleOrder();
        order.AddItem(p1.Id, 3, p1.Price);
        order.AddItem(p2.Id, 2, p2.Price);
        var products = new Dictionary<Guid, Product> { [p1.Id] = p1, [p2.Id] = p2 };

        _stockService.DebitForOrder(order, products);
        p1.StockQty.Should().Be(7);
        p2.StockQty.Should().Be(3);

        _stockService.RestoreForOrder(order, products);
        p1.StockQty.Should().Be(10);
        p2.StockQty.Should().Be(5);
    }

    [Fact]
    public void AuditLog_Create_ShouldNormalizeUtcAndPopulateFields()
    {
        var userId = Guid.NewGuid();
        var entityId = Guid.NewGuid();

        var log = AuditLog.Create(userId, "Order", entityId, "Approve", "{\"status\":\"Pending\"}", "{\"status\":\"Approved\"}", NowUtc);

        log.UserId.Should().Be(userId);
        log.Entity.Should().Be("Order");
        log.EntityId.Should().Be(entityId);
        log.Action.Should().Be("Approve");
        log.Before.Should().Be("{\"status\":\"Pending\"}");
        log.After.Should().Be("{\"status\":\"Approved\"}");
        log.CreatedAt.Should().Be(NowUtc);
    }

    private static Order CreateSampleOrder() =>
        Order.Create(Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), NowUtc, NowUtc);
}
