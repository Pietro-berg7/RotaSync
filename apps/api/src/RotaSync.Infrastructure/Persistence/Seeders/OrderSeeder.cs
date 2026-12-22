using Microsoft.EntityFrameworkCore;
using RotaSync.Domain.Orders.Entities;
using RotaSync.Domain.Orders.Enums;
using RotaSync.Infrastructure.Persistence.Context;

namespace RotaSync.Infrastructure.Persistence.Seeders;

public sealed class OrderSeeder
{
    private const string SellerEmail = "seller@rotasync.dev";

    private readonly ApplicationDbContext _dbContext;
    private readonly TimeProvider _timeProvider;

    public OrderSeeder(ApplicationDbContext dbContext, TimeProvider timeProvider)
    {
        _dbContext = dbContext;
        _timeProvider = timeProvider;
    }

    public async Task SeedAsync(CancellationToken cancellationToken = default)
    {
        var seller = await _dbContext.Users
            .AsNoTracking()
            .FirstOrDefaultAsync(user => user.Email == SellerEmail, cancellationToken);

        if (seller is null)
        {
            return;
        }

        var customers = await _dbContext.Customers
            .AsNoTracking()
            .OrderBy(customer => customer.Document)
            .ToListAsync(cancellationToken);

        var products = await _dbContext.Products
            .Where(product => product.IsActive)
            .OrderBy(product => product.Sku)
            .ToListAsync(cancellationToken);

        if (customers.Count == 0 || products.Count < 3)
        {
            return;
        }

        var specs = BuildOrderSpecs();
        var clientRequestIds = specs.Select(spec => spec.ClientRequestId).ToHashSet();

        var existingRequestIds = (await _dbContext.Orders
            .IgnoreQueryFilters()
            .Where(order => order.SellerId == seller.Id && clientRequestIds.Contains(order.ClientRequestId))
            .Select(order => order.ClientRequestId)
            .ToListAsync(cancellationToken))
            .ToHashSet();

        var utcNow = _timeProvider.GetUtcNow().UtcDateTime;
        var createdOrders = new List<(Order Order, DateTime CreatedAtUtc)>();

        foreach (var spec in specs)
        {
            if (existingRequestIds.Contains(spec.ClientRequestId))
            {
                continue;
            }

            var createdAtUtc = utcNow.AddDays(-spec.DaysAgo).AddHours(-spec.HourOffset);
            var customer = customers[spec.CustomerIndex % customers.Count];
            var orderNumber = await _dbContext.Database
                .SqlQueryRaw<int>("SELECT nextval('order_number_seq')::int AS \"Value\"")
                .SingleAsync(cancellationToken);

            var order = Order.Create(
                clientRequestId: spec.ClientRequestId,
                customerId: customer.Id,
                sellerId: seller.Id,
                createdAtDevice: createdAtUtc,
                syncedAt: createdAtUtc.AddMinutes(5),
                notes: spec.Notes);

            order.AssignNumber(orderNumber);

            foreach (var itemSpec in spec.Items)
            {
                var product = products[itemSpec.ProductIndex % products.Count];
                order.AddItem(product.Id, itemSpec.Quantity, product.Price);
            }

            switch (spec.Status)
            {
                case OrderStatus.Approved:
                    order.Approve();
                    DebitStockForOrder(order, products);
                    break;

                case OrderStatus.Invoiced:
                    order.Approve();
                    order.Invoice();
                    DebitStockForOrder(order, products);
                    break;

                case OrderStatus.Canceled:
                    order.Cancel();
                    break;

                case OrderStatus.Pending:
                default:
                    break;
            }

            await _dbContext.Orders.AddAsync(order, cancellationToken);
            createdOrders.Add((order, createdAtUtc));
        }

        if (createdOrders.Count == 0)
        {
            return;
        }

        await _dbContext.SaveChangesAsync(cancellationToken);

        foreach (var (order, createdAtUtc) in createdOrders)
        {
            await _dbContext.Orders
                .Where(o => o.Id == order.Id)
                .ExecuteUpdateAsync(
                    setters => setters
                        .SetProperty(o => o.CreatedAt, createdAtUtc)
                        .SetProperty(o => o.UpdatedAt, createdAtUtc),
                    cancellationToken);
        }
    }

    private static void DebitStockForOrder(
        Order order,
        IReadOnlyList<Domain.Products.Entities.Product> products)
    {
        var productsById = products.ToDictionary(product => product.Id);

        foreach (var item in order.Items)
        {
            var product = productsById[item.ProductId];
            product.DebitStock(item.Quantity);
        }
    }

    private static IReadOnlyList<SeedOrderSpec> BuildOrderSpecs()
    {
        // 25 deterministic orders across the last 30 days:
        // 6 Pending, 7 Approved, 8 Invoiced, 4 Canceled
        var statuses = new OrderStatus[]
        {
            // Pending (6)
            OrderStatus.Pending, OrderStatus.Pending, OrderStatus.Pending,
            OrderStatus.Pending, OrderStatus.Pending, OrderStatus.Pending,
            // Approved (7)
            OrderStatus.Approved, OrderStatus.Approved, OrderStatus.Approved,
            OrderStatus.Approved, OrderStatus.Approved, OrderStatus.Approved,
            OrderStatus.Approved,
            // Invoiced (8)
            OrderStatus.Invoiced, OrderStatus.Invoiced, OrderStatus.Invoiced,
            OrderStatus.Invoiced, OrderStatus.Invoiced, OrderStatus.Invoiced,
            OrderStatus.Invoiced, OrderStatus.Invoiced,
            // Canceled (4)
            OrderStatus.Canceled, OrderStatus.Canceled, OrderStatus.Canceled,
            OrderStatus.Canceled
        };

        var specs = new List<SeedOrderSpec>(25);

        for (var i = 0; i < 25; i++)
        {
            var index = i + 1;
            var status = statuses[i];
            var daysAgo = (i * 29) / 24;
            var hourOffset = (i % 6) + 1;

            var p1 = (i * 3) % 38;
            var p2 = (p1 + 5) % 38;
            var p3 = (p1 + 11) % 38;

            var items = new List<SeedOrderItemSpec>
            {
                new(p1, (i % 3) + 1),
                new(p2, ((i + 1) % 3) + 1)
            };

            if (i % 2 == 0)
            {
                items.Add(new(p3, 1));
            }

            specs.Add(new SeedOrderSpec(
                ClientRequestId: CreateDeterministicGuid(index),
                CustomerIndex: i,
                Status: status,
                DaysAgo: daysAgo,
                HourOffset: hourOffset,
                Notes: $"Pedido seed #{index:00} ({status})",
                Items: items));
        }

        return specs;
    }

    private static Guid CreateDeterministicGuid(int index)
    {
        return Guid.Parse($"04000000-0000-0000-0000-{index:000000000000}");
    }

    private sealed record SeedOrderSpec(
        Guid ClientRequestId,
        int CustomerIndex,
        OrderStatus Status,
        int DaysAgo,
        int HourOffset,
        string Notes,
        IReadOnlyList<SeedOrderItemSpec> Items);

    private sealed record SeedOrderItemSpec(int ProductIndex, int Quantity);
}
