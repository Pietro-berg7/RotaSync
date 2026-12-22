using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RotaSync.Api.IntegrationTests.Fixtures;
using RotaSync.Application.Features.Auth.DTOs;
using RotaSync.Domain.Orders.Enums;
using RotaSync.Infrastructure.Persistence.Context;
using RotaSync.Infrastructure.Persistence.Seeders;

namespace RotaSync.Api.IntegrationTests.Dashboard;

public sealed class DashboardEndpointsTests : IClassFixture<PostgresContainerFixture>
{
    private readonly PostgresContainerFixture _postgres;

    public DashboardEndpointsTests(PostgresContainerFixture postgres)
    {
        _postgres = postgres;
    }

    [Fact]
    public async Task CA08_Seller_ShouldReceiveForbidden_OnDashboardSummary()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var sellerToken = await LoginAsync(client, "seller@rotasync.dev", "Seller@123");

        var today = DateOnly.FromDateTime(DateTime.UtcNow);
        var from = today.AddDays(-30);

        var response = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            $"/api/dashboard/summary?from={from:yyyy-MM-dd}&to={today:yyyy-MM-dd}",
            sellerToken);

        response.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task CA09_Admin_ShouldReceiveSummaryMatchingIndependentCalculationOverSeededOrders()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var to = DateOnly.FromDateTime(DateTime.UtcNow);
        var from = to.AddDays(-35);
        var fromUtc = DateTime.SpecifyKind(from.ToDateTime(TimeOnly.MinValue), DateTimeKind.Utc);
        var toExclusiveUtc = DateTime.SpecifyKind(to.AddDays(1).ToDateTime(TimeOnly.MinValue), DateTimeKind.Utc);

        var response = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            $"/api/dashboard/summary?from={from:yyyy-MM-dd}&to={to:yyyy-MM-dd}",
            adminToken);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var root = doc.RootElement;

        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();

        var qualifyingOrders = await dbContext.Orders
            .AsNoTracking()
            .Include(o => o.Items)
            .Where(o => (o.Status == OrderStatus.Approved || o.Status == OrderStatus.Invoiced)
                        && o.CreatedAt >= fromUtc
                        && o.CreatedAt < toExclusiveUtc)
            .ToListAsync();

        qualifyingOrders.Should().NotBeEmpty();

        var expectedTotalSales = qualifyingOrders.Sum(o => o.Total);
        var expectedOrderCount = qualifyingOrders.Count;
        var expectedAverageTicket = Math.Round(expectedTotalSales / expectedOrderCount, 2);

        root.GetProperty("totalSales").GetDecimal().Should().Be(expectedTotalSales);
        root.GetProperty("orderCount").GetInt32().Should().Be(expectedOrderCount);
        root.GetProperty("averageTicket").GetDecimal().Should().Be(expectedAverageTicket);

        var productsById = await dbContext.Products
            .AsNoTracking()
            .ToDictionaryAsync(p => p.Id);

        var expectedTop5 = qualifyingOrders
            .SelectMany(o => o.Items)
            .GroupBy(i => i.ProductId)
            .Select(g => new
            {
                ProductId = g.Key,
                Sku = productsById[g.Key].Sku,
                QuantitySold = g.Sum(i => i.Quantity),
                TotalAmount = g.Sum(i => i.Total)
            })
            .OrderByDescending(x => x.TotalAmount)
            .ThenByDescending(x => x.QuantitySold)
            .ThenBy(x => x.Sku, StringComparer.Ordinal)
            .Take(5)
            .ToList();

        var actualTopProducts = root.GetProperty("topProducts").EnumerateArray().ToList();
        actualTopProducts.Should().HaveCount(expectedTop5.Count);

        for (var i = 0; i < expectedTop5.Count; i++)
        {
            actualTopProducts[i].GetProperty("productId").GetGuid().Should().Be(expectedTop5[i].ProductId);
            actualTopProducts[i].GetProperty("sku").GetString().Should().Be(expectedTop5[i].Sku);
            actualTopProducts[i].GetProperty("quantitySold").GetInt32().Should().Be(expectedTop5[i].QuantitySold);
            actualTopProducts[i].GetProperty("totalAmount").GetDecimal().Should().Be(expectedTop5[i].TotalAmount);
        }

        var expectedSalesByDay = qualifyingOrders
            .GroupBy(o => DateOnly.FromDateTime(DateTime.SpecifyKind(o.CreatedAt, DateTimeKind.Utc)))
            .OrderBy(g => g.Key)
            .Select(g => new
            {
                Date = g.Key.ToString("yyyy-MM-dd"),
                TotalSales = g.Sum(o => o.Total),
                OrderCount = g.Count()
            })
            .ToList();

        var actualSalesByDay = root.GetProperty("salesByDay").EnumerateArray().ToList();
        actualSalesByDay.Should().HaveCount(expectedSalesByDay.Count);

        for (var i = 0; i < expectedSalesByDay.Count; i++)
        {
            actualSalesByDay[i].GetProperty("date").GetString().Should().Be(expectedSalesByDay[i].Date);
            actualSalesByDay[i].GetProperty("totalSales").GetDecimal().Should().Be(expectedSalesByDay[i].TotalSales);
            actualSalesByDay[i].GetProperty("orderCount").GetInt32().Should().Be(expectedSalesByDay[i].OrderCount);
        }
    }

    [Fact]
    public async Task CA09_EmptyPeriod_ShouldReturnZeroedKpisAndEmptySeries()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var response = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            "/api/dashboard/summary?from=2020-01-01&to=2020-01-07",
            adminToken);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var root = doc.RootElement;

        root.GetProperty("orderCount").GetInt32().Should().Be(0);
        root.GetProperty("totalSales").GetDecimal().Should().Be(0m);
        root.GetProperty("averageTicket").GetDecimal().Should().Be(0m);
        root.GetProperty("topProducts").EnumerateArray().Should().BeEmpty();
        root.GetProperty("salesByDay").EnumerateArray().Should().BeEmpty();
    }

    [Fact]
    public async Task GetSummary_WithFromGreaterThanTo_ShouldReturnBadRequest()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var response = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            "/api/dashboard/summary?from=2026-12-10&to=2026-12-01",
            adminToken);

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    private RotaSyncWebApplicationFactory CreateFactory() =>
        new(
            _postgres.ConnectionString,
            autoMigrate: true,
            autoSeed: false,
            loginPermitLimit: 1000,
            trustPrivateNetworks: false);

    private static async Task SeedAsync(RotaSyncWebApplicationFactory factory)
    {
        using var scope = factory.Services.CreateScope();
        var seeder = scope.ServiceProvider.GetRequiredService<DatabaseSeeder>();
        await seeder.SeedAsync();
    }

    private static async Task<string> LoginAsync(HttpClient client, string email, string password)
    {
        var response = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest(email, password));
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var auth = (await response.Content.ReadFromJsonAsync<AuthResponse>())!;
        return auth.AccessToken;
    }

    private static async Task<HttpResponseMessage> SendAuthorizedAsync(
        HttpClient client,
        HttpMethod method,
        string url,
        string accessToken)
    {
        using var request = new HttpRequestMessage(method, url);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        return await client.SendAsync(request);
    }
}
