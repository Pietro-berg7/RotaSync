using Microsoft.EntityFrameworkCore;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Domain.Orders.Entities;
using RotaSync.Domain.Orders.Enums;
using RotaSync.Infrastructure.Persistence.Context;

namespace RotaSync.Infrastructure.Persistence.Repositories;

public sealed class OrderRepository : IOrderRepository
{
    private readonly ApplicationDbContext _dbContext;

    public OrderRepository(ApplicationDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    public Task<Order?> GetByIdAsync(Guid id, bool includeItems = true, CancellationToken ct = default)
    {
        IQueryable<Order> query = _dbContext.Orders;
        if (includeItems)
        {
            query = query.Include(order => order.Items);
        }

        return query.FirstOrDefaultAsync(order => order.Id == id, ct);
    }

    public Task<Order?> GetBySellerAndClientRequestIdAsync(
        Guid sellerId,
        Guid clientRequestId,
        CancellationToken ct = default)
    {
        return _dbContext.Orders
            .Include(order => order.Items)
            .FirstOrDefaultAsync(
                order => order.SellerId == sellerId && order.ClientRequestId == clientRequestId,
                ct);
    }

    public Task<Order?> GetBySellerAndClientRequestIdIncludingDeletedAsync(
        Guid sellerId,
        Guid clientRequestId,
        CancellationToken ct = default)
    {
        return _dbContext.Orders
            .IgnoreQueryFilters()
            .Include(order => order.Items)
            .FirstOrDefaultAsync(
                order => order.SellerId == sellerId && order.ClientRequestId == clientRequestId,
                ct);
    }

    public async Task<(IReadOnlyList<Order> Items, int TotalCount)> GetPagedAsync(
        OrderStatus? status,
        DateTime? fromUtc,
        DateTime? toExclusiveUtc,
        Guid? sellerId,
        int page,
        int pageSize,
        CancellationToken ct = default)
    {
        var query = _dbContext.Orders
            .AsNoTracking()
            .Include(order => order.Items)
            .AsQueryable();

        if (status.HasValue)
        {
            query = query.Where(order => order.Status == status.Value);
        }

        if (sellerId.HasValue)
        {
            query = query.Where(order => order.SellerId == sellerId.Value);
        }

        if (fromUtc.HasValue)
        {
            query = query.Where(order => order.CreatedAt >= fromUtc.Value);
        }

        if (toExclusiveUtc.HasValue)
        {
            query = query.Where(order => order.CreatedAt < toExclusiveUtc.Value);
        }

        var totalCount = await query.CountAsync(ct);

        var items = await query
            .OrderByDescending(order => order.CreatedAt)
            .ThenByDescending(order => order.Id)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(ct);

        return (items, totalCount);
    }

    public async Task AddAsync(Order order, CancellationToken ct = default)
    {
        await _dbContext.Orders.AddAsync(order, ct);
    }

    public void RemoveItems(IEnumerable<OrderItem> items)
    {
        _dbContext.OrderItems.RemoveRange(items);
    }

    public void SetExpectedVersion(Order order, uint expectedVersion)
    {
        _dbContext.Entry(order).Property(o => o.Version).OriginalValue = expectedVersion;
    }

    public Task<int> NextOrderNumberAsync(CancellationToken ct = default)
    {
        return _dbContext.Database
            .SqlQueryRaw<int>("SELECT nextval('order_number_seq')::int AS \"Value\"")
            .SingleAsync(ct);
    }
}
