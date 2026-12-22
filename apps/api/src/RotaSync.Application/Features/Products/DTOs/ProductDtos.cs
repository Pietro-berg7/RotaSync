namespace RotaSync.Application.Features.Products.DTOs;

public sealed record ProductDto(
    Guid Id,
    string Sku,
    string Name,
    decimal Price,
    int StockQty,
    bool IsActive,
    DateTime CreatedAt,
    DateTime UpdatedAt,
    uint Version = 0);

public sealed record CreateProductRequest(
    string Sku,
    string Name,
    decimal Price,
    int StockQty = 0,
    bool IsActive = true);

public sealed record UpdateProductRequest(
    string Sku,
    string Name,
    decimal Price,
    bool IsActive,
    uint? Version = null);

public sealed record AdjustStockRequest(
    int Delta,
    string Reason,
    uint? Version = null);
