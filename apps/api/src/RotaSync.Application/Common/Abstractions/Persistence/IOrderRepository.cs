using RotaSync.Domain.Orders.Entities;
using RotaSync.Domain.Orders.Enums;

namespace RotaSync.Application.Common.Abstractions.Persistence;

public interface IOrderRepository
{
    Task<Order?> GetByIdAsync(Guid id, bool includeItems = true, CancellationToken ct = default);
    Task<Order?> GetBySellerAndClientRequestIdAsync(Guid sellerId, Guid clientRequestId, CancellationToken ct = default);
    Task<Order?> GetBySellerAndClientRequestIdIncludingDeletedAsync(Guid sellerId, Guid clientRequestId, CancellationToken ct = default);
    Task<(IReadOnlyList<Order> Items, int TotalCount)> GetPagedAsync(
        OrderStatus? status,
        DateTime? fromUtc,
        DateTime? toExclusiveUtc,
        Guid? sellerId,
        int page,
        int pageSize,
        CancellationToken ct = default);
    Task AddAsync(Order order, CancellationToken ct = default);
    void RemoveItems(IEnumerable<OrderItem> items);
    void SetExpectedVersion(Order order, uint expectedVersion);
    Task<int> NextOrderNumberAsync(CancellationToken ct = default);
}
