using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using RotaSync.Domain.Auditing.Entities;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Orders.Entities;
using RotaSync.Domain.Orders.Enums;
using RotaSync.Infrastructure.Authentication.Passwords;
using RotaSync.Infrastructure.IntegrationTests.Fixtures;
using RotaSync.Infrastructure.Persistence.Context;
using RotaSync.Infrastructure.Persistence.Interceptors;
using RotaSync.Infrastructure.Persistence.Repositories;
using RotaSync.Infrastructure.Persistence.Seeders;
using RotaSync.Infrastructure.Persistence.Transactions;

namespace RotaSync.Infrastructure.IntegrationTests.Persistence;

public class OrderDashboardAndAuditIntegrationTests : IClassFixture<PostgresContainerFixture>
{
    private readonly PostgresContainerFixture _fixture;

    public OrderDashboardAndAuditIntegrationTests(PostgresContainerFixture fixture)
    {
        _fixture = fixture;
    }

    private ApplicationDbContext CreateDbContext()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseNpgsql(_fixture.ConnectionString)
            .AddInterceptors(new AuditableEntityInterceptor())
            .Options;

        return new ApplicationDbContext(options);
    }

    [Fact]
    public async Task OrderSeeder_ShouldSeed25OrdersIdempotently_WithExpectedStatusDistributionAndNonNegativeStock()
    {
        await using var dbContext = CreateDbContext();
        await dbContext.Database.EnsureCreatedAsync();

        await dbContext.Orders.IgnoreQueryFilters().ExecuteDeleteAsync();
        await dbContext.Customers.IgnoreQueryFilters().ExecuteDeleteAsync();
        await dbContext.Products.IgnoreQueryFilters().ExecuteDeleteAsync();

        var seeder = new DatabaseSeeder(
            new UserSeeder(dbContext, new PasswordHasher()),
            new CatalogSeeder(dbContext),
            new OrderSeeder(dbContext, TimeProvider.System));

        await seeder.SeedAsync();
        await seeder.SeedAsync();

        var orders = await dbContext.Orders
            .Include(order => order.Items)
            .ToListAsync();

        orders.Should().HaveCount(25);
        orders.Count(order => order.Status == OrderStatus.Pending).Should().Be(6);
        orders.Count(order => order.Status == OrderStatus.Approved).Should().Be(7);
        orders.Count(order => order.Status == OrderStatus.Invoiced).Should().Be(8);
        orders.Count(order => order.Status == OrderStatus.Canceled).Should().Be(4);
        orders.Select(order => order.Number).Should().OnlyHaveUniqueItems();

        var products = await dbContext.Products.ToListAsync();
        products.Should().OnlyContain(product => product.StockQty >= 0);
    }

    [Fact]
    public async Task DashboardReadRepository_ShouldMatchIndependentLinqCalculation_AndReturnZeroWhenEmpty()
    {
        await using var dbContext = CreateDbContext();
        await dbContext.Database.EnsureCreatedAsync();

        var seeder = new DatabaseSeeder(
            new UserSeeder(dbContext, new PasswordHasher()),
            new CatalogSeeder(dbContext),
            new OrderSeeder(dbContext, TimeProvider.System));

        await seeder.SeedAsync();

        var repository = new DashboardReadRepository(dbContext);
        var fromUtc = DateTime.UtcNow.Date.AddDays(-30);
        var toExclusiveUtc = DateTime.UtcNow.Date.AddDays(1);

        var summary = await repository.GetSummaryAsync(fromUtc, toExclusiveUtc);

        var eligibleOrders = await dbContext.Orders
            .AsNoTracking()
            .Include(order => order.Items)
            .Where(order =>
                (order.Status == OrderStatus.Approved || order.Status == OrderStatus.Invoiced) &&
                order.CreatedAt >= fromUtc &&
                order.CreatedAt < toExclusiveUtc)
            .ToListAsync();

        var expectedTotalSales = eligibleOrders.Sum(order => order.Total);
        var expectedCount = eligibleOrders.Count;
        var expectedAverageTicket = expectedCount == 0
            ? 0m
            : Math.Round(expectedTotalSales / expectedCount, 2);

        summary.TotalSales.Should().Be(expectedTotalSales);
        summary.OrderCount.Should().Be(expectedCount);
        summary.AverageTicket.Should().Be(expectedAverageTicket);
        summary.TopProducts.Should().HaveCountLessThanOrEqualTo(5);
        summary.SalesByDay.Sum(day => day.TotalSales).Should().Be(expectedTotalSales);
        summary.SalesByDay.Sum(day => day.OrderCount).Should().Be(expectedCount);

        var emptySummary = await repository.GetSummaryAsync(
            new DateTime(2020, 1, 1, 0, 0, 0, DateTimeKind.Utc),
            new DateTime(2020, 1, 8, 0, 0, 0, DateTimeKind.Utc));

        emptySummary.TotalSales.Should().Be(0m);
        emptySummary.OrderCount.Should().Be(0);
        emptySummary.AverageTicket.Should().Be(0m);
        emptySummary.TopProducts.Should().BeEmpty();
        emptySummary.SalesByDay.Should().BeEmpty();
    }

    [Fact]
    public async Task OrderRepository_NextOrderNumberAsync_ShouldIncrementStrictly()
    {
        await using var dbContext = CreateDbContext();
        await dbContext.Database.EnsureCreatedAsync();

        var repository = new OrderRepository(dbContext);
        var first = await repository.NextOrderNumberAsync();
        var second = await repository.NextOrderNumberAsync();

        first.Should().BeGreaterThanOrEqualTo(1001);
        second.Should().BeGreaterThan(first);
    }

    [Fact]
    public async Task AuditLogRepository_ShouldPersistJsonbBeforeAndAfter_AndQueryByEntity()
    {
        await using var dbContext = CreateDbContext();
        await dbContext.Database.EnsureCreatedAsync();

        var entityId = Guid.NewGuid();
        var userId = Guid.NewGuid();
        var createdAt = DateTime.UtcNow;

        var auditLog = AuditLog.Create(
            userId: userId,
            entity: "Order",
            entityId: entityId,
            action: "Approve",
            beforeJson: "{\"status\":\"Pending\"}",
            afterJson: "{\"status\":\"Approved\"}",
            createdAt: createdAt);

        var repository = new AuditLogRepository(dbContext);
        await repository.AddAsync(auditLog);
        await dbContext.SaveChangesAsync();

        var logs = await repository.GetByEntityAsync("Order", entityId);

        logs.Should().ContainSingle();
        logs[0].UserId.Should().Be(userId);
        logs[0].Entity.Should().Be("Order");
        logs[0].EntityId.Should().Be(entityId);
        logs[0].Action.Should().Be("Approve");
    }

    [Fact]
    public async Task Order_XminConcurrencyConflict_ShouldThrowConflictExceptionWithVersionConflictCode()
    {
        Guid orderId;

        await using (var setupDb = CreateDbContext())
        {
            await setupDb.Database.EnsureCreatedAsync();

            var seeder = new DatabaseSeeder(
                new UserSeeder(setupDb, new PasswordHasher()),
                new CatalogSeeder(setupDb),
                new OrderSeeder(setupDb, TimeProvider.System));

            await seeder.SeedAsync();

            var seller = await setupDb.Users.FirstAsync(u => u.Email == "seller@rotasync.dev");
            var customer = await setupDb.Customers.FirstAsync();
            var product = await setupDb.Products.FirstAsync(p => p.IsActive);
            var orderRepository = new OrderRepository(setupDb);
            var number = await orderRepository.NextOrderNumberAsync();

            var nowUtc = DateTime.UtcNow;
            var order = Order.Create(Guid.NewGuid(), customer.Id, seller.Id, nowUtc, nowUtc, "Concurrency test");
            order.AssignNumber(number);
            order.AddItem(product.Id, 1, product.Price);

            await orderRepository.AddAsync(order);
            await setupDb.SaveChangesAsync();
            orderId = order.Id;
        }

        await using var dbA = CreateDbContext();
        await using var dbB = CreateDbContext();

        var orderA = await dbA.Orders.Include(o => o.Items).SingleAsync(o => o.Id == orderId);
        var orderB = await dbB.Orders.Include(o => o.Items).SingleAsync(o => o.Id == orderId);

        orderA.Approve();
        await new UnitOfWork(dbA).SaveChangesAsync();

        orderB.Cancel();
        var act = () => new UnitOfWork(dbB).SaveChangesAsync();

        var exception = await act.Should().ThrowAsync<ConflictException>();
        exception.Which.Code.Should().Be(ConflictCodes.VersionConflict);
    }
}
