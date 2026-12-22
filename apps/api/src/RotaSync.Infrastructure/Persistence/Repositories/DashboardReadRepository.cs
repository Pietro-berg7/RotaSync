using System.Data;
using Dapper;
using Microsoft.EntityFrameworkCore;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Application.Features.Dashboard.DTOs;
using RotaSync.Infrastructure.Persistence.Context;

namespace RotaSync.Infrastructure.Persistence.Repositories;

public sealed class DashboardReadRepository : IDashboardReadRepository
{
    private const string SummarySql = """
        SELECT
            COALESCE(SUM(o."Total"), 0) AS TotalSales,
            COUNT(*)::int AS OrderCount,
            CASE WHEN COUNT(*) = 0 THEN 0 ELSE ROUND(SUM(o."Total") / COUNT(*), 2) END AS AverageTicket
        FROM orders o
        WHERE o."IsDeleted" = false
          AND o."Status" IN ('Approved', 'Invoiced')
          AND o."CreatedAt" >= @FromUtc
          AND o."CreatedAt" < @ToExclusiveUtc;
        """;

    private const string TopProductsSql = """
        SELECT
            p."Id" AS ProductId,
            p."Sku" AS Sku,
            p."Name" AS Name,
            SUM(oi."Quantity")::int AS QuantitySold,
            SUM(oi."Total") AS TotalAmount
        FROM order_items oi
        INNER JOIN orders o ON o."Id" = oi."OrderId"
        INNER JOIN products p ON p."Id" = oi."ProductId"
        WHERE o."IsDeleted" = false
          AND o."Status" IN ('Approved', 'Invoiced')
          AND o."CreatedAt" >= @FromUtc
          AND o."CreatedAt" < @ToExclusiveUtc
        GROUP BY p."Id", p."Sku", p."Name"
        ORDER BY TotalAmount DESC, QuantitySold DESC, p."Sku" ASC
        LIMIT 5;
        """;

    private const string SalesByDaySql = """
        SELECT
            (o."CreatedAt" AT TIME ZONE 'UTC')::date::text AS Date,
            SUM(o."Total") AS TotalSales,
            COUNT(*)::int AS OrderCount
        FROM orders o
        WHERE o."IsDeleted" = false
          AND o."Status" IN ('Approved', 'Invoiced')
          AND o."CreatedAt" >= @FromUtc
          AND o."CreatedAt" < @ToExclusiveUtc
        GROUP BY (o."CreatedAt" AT TIME ZONE 'UTC')::date
        ORDER BY Date ASC;
        """;

    private readonly ApplicationDbContext _dbContext;

    public DashboardReadRepository(ApplicationDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    public async Task<DashboardSummaryDto> GetSummaryAsync(
        DateTime fromUtc,
        DateTime toExclusiveUtc,
        CancellationToken ct = default)
    {
        var parameters = new
        {
            FromUtc = DateTime.SpecifyKind(fromUtc, DateTimeKind.Utc),
            ToExclusiveUtc = DateTime.SpecifyKind(toExclusiveUtc, DateTimeKind.Utc)
        };

        var connection = _dbContext.Database.GetDbConnection();
        var shouldClose = connection.State != ConnectionState.Open;

        if (shouldClose)
        {
            await connection.OpenAsync(ct);
        }

        try
        {
            var summary = await connection.QuerySingleAsync<SummaryRow>(
                new CommandDefinition(SummarySql, parameters, cancellationToken: ct));

            var topProducts = (await connection.QueryAsync<TopProductRow>(
                new CommandDefinition(TopProductsSql, parameters, cancellationToken: ct)))
                .Select(row => new TopProductDto(
                    row.ProductId,
                    row.Sku,
                    row.Name,
                    row.QuantitySold,
                    row.TotalAmount))
                .ToList();

            var salesByDay = (await connection.QueryAsync<SalesByDayRow>(
                new CommandDefinition(SalesByDaySql, parameters, cancellationToken: ct)))
                .Select(row => new SalesByDayDto(
                    row.Date,
                    row.TotalSales,
                    row.OrderCount))
                .ToList();

            var averageTicket = summary.OrderCount == 0 ? 0m : summary.AverageTicket;

            return new DashboardSummaryDto(
                summary.TotalSales,
                summary.OrderCount,
                averageTicket,
                topProducts,
                salesByDay);
        }
        finally
        {
            if (shouldClose)
            {
                await connection.CloseAsync();
            }
        }
    }

    private sealed record SummaryRow(
        decimal TotalSales,
        int OrderCount,
        decimal AverageTicket);

    private sealed record TopProductRow(
        Guid ProductId,
        string Sku,
        string Name,
        int QuantitySold,
        decimal TotalAmount);

    private sealed record SalesByDayRow(
        string Date,
        decimal TotalSales,
        int OrderCount);
}
