namespace RotaSync.Application.Features.Orders.DTOs;

public sealed record CreateOrderItemRequest(
    Guid ProductId,
    int Quantity);

public sealed record CreateOrderRequest(
    Guid ClientRequestId,
    Guid CustomerId,
    DateTime CreatedAtDevice,
    string? Notes,
    IReadOnlyList<CreateOrderItemRequest> Items);

public sealed record UpdateOrderRequest(
    Guid CustomerId,
    uint Version,
    IReadOnlyList<CreateOrderItemRequest> Items,
    string? Notes = null);

public sealed record OrderTransitionRequest(
    uint? Version = null);

public sealed record OrderItemDto(
    Guid Id,
    Guid ProductId,
    string ProductSku,
    string ProductName,
    int Quantity,
    decimal UnitPrice,
    decimal Total);

public sealed record OrderDto(
    Guid Id,
    int Number,
    Guid ClientRequestId,
    Guid CustomerId,
    string CustomerName,
    Guid SellerId,
    string SellerName,
    string Status,
    string? Notes,
    decimal Total,
    DateTime CreatedAtDevice,
    DateTime SyncedAt,
    DateTime CreatedAt,
    uint Version,
    IReadOnlyList<OrderItemDto> Items);

public sealed record CreateOrderResult(
    OrderDto Order,
    bool IsCreated);
