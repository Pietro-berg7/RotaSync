namespace RotaSync.Application.Features.Dashboard.DTOs;

public sealed record TopProductDto(
    Guid ProductId,
    string Sku,
    string Name,
    int QuantitySold,
    decimal TotalAmount);

public sealed record SalesByDayDto(
    string Date,
    decimal TotalSales,
    int OrderCount);

public sealed record DashboardSummaryDto(
    decimal TotalSales,
    int OrderCount,
    decimal AverageTicket,
    IReadOnlyList<TopProductDto> TopProducts,
    IReadOnlyList<SalesByDayDto> SalesByDay);
