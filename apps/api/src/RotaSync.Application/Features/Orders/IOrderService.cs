using RotaSync.Application.Common.Models;
using RotaSync.Application.Features.Orders.DTOs;
using RotaSync.Domain.Orders.Enums;

namespace RotaSync.Application.Features.Orders;

public interface IOrderService
{
    Task<CreateOrderResult> CreateAsync(CreateOrderRequest request, CancellationToken ct = default);
    Task<PagedResult<OrderDto>> GetPagedAsync(
        OrderStatus? status,
        DateOnly? from,
        DateOnly? to,
        Guid? sellerId,
        int page,
        int pageSize,
        CancellationToken ct = default);
    Task<OrderDto> GetByIdAsync(Guid id, CancellationToken ct = default);
    Task<OrderDto> UpdateAsync(Guid id, UpdateOrderRequest request, CancellationToken ct = default);
    Task DeleteAsync(Guid id, uint version, CancellationToken ct = default);
    Task<OrderDto> ApproveAsync(Guid id, OrderTransitionRequest request, CancellationToken ct = default);
    Task<OrderDto> InvoiceAsync(Guid id, OrderTransitionRequest request, CancellationToken ct = default);
    Task<OrderDto> CancelAsync(Guid id, OrderTransitionRequest request, CancellationToken ct = default);
}
