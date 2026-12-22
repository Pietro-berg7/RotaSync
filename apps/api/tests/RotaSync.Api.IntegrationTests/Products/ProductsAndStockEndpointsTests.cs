using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RotaSync.Api.IntegrationTests.Fixtures;
using RotaSync.Application.Common.Models;
using RotaSync.Application.Features.Auth.DTOs;
using RotaSync.Application.Features.Products.DTOs;
using RotaSync.Infrastructure.Persistence.Context;
using RotaSync.Infrastructure.Persistence.Seeders;

namespace RotaSync.Api.IntegrationTests.Products;

public sealed class ProductsAndStockEndpointsTests : IClassFixture<PostgresContainerFixture>
{
    private static int _skuCounter;

    private readonly PostgresContainerFixture _postgres;

    public ProductsAndStockEndpointsTests(PostgresContainerFixture postgres)
    {
        _postgres = postgres;
    }

    [Fact]
    public async Task Admin_ShouldPerformFullCrud_AdjustStock_AndPersistSoftDeleteInDatabase()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var sku = NextSku();
        var createResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/products",
            adminToken,
            new
            {
                sku = sku.ToLowerInvariant(),
                name = "Café Especial Torra Média",
                price = 39.90m,
                stockQty = 20,
                isActive = true
            });

        createResponse.StatusCode.Should().Be(HttpStatusCode.Created);
        createResponse.Headers.Location.Should().NotBeNull();

        var created = (await createResponse.Content.ReadFromJsonAsync<ProductDto>())!;
        created.Sku.Should().Be(sku);
        created.Name.Should().Be("Café Especial Torra Média");
        created.Price.Should().Be(39.90m);
        created.StockQty.Should().Be(20);
        created.IsActive.Should().BeTrue();

        var getResponse = await SendAuthorizedAsync(client, HttpMethod.Get, $"/api/products/{created.Id}", adminToken);
        getResponse.StatusCode.Should().Be(HttpStatusCode.OK);

        var updatedSku = NextSku();
        var updateResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/products/{created.Id}",
            adminToken,
            new
            {
                sku = updatedSku,
                name = "Café Especial Torra Escura",
                price = 44.50m,
                isActive = true
            });

        updateResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var updated = (await updateResponse.Content.ReadFromJsonAsync<ProductDto>())!;
        updated.Sku.Should().Be(updatedSku);
        updated.Name.Should().Be("Café Especial Torra Escura");
        updated.Price.Should().Be(44.50m);
        updated.StockQty.Should().Be(20);

        var addStockResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            $"/api/products/{created.Id}/stock-adjustments",
            adminToken,
            new { delta = 10, reason = "Reposição de estoque" });
        addStockResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        (await addStockResponse.Content.ReadFromJsonAsync<ProductDto>())!.StockQty.Should().Be(30);

        var removeStockResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            $"/api/products/{created.Id}/stock-adjustments",
            adminToken,
            new { delta = -5, reason = "Ajuste de inventário" });
        removeStockResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        (await removeStockResponse.Content.ReadFromJsonAsync<ProductDto>())!.StockQty.Should().Be(25);

        var deleteResponse = await SendAuthorizedAsync(client, HttpMethod.Delete, $"/api/products/{created.Id}", adminToken);
        deleteResponse.StatusCode.Should().Be(HttpStatusCode.NoContent);

        var getAfterDelete = await SendAuthorizedAsync(client, HttpMethod.Get, $"/api/products/{created.Id}", adminToken);
        getAfterDelete.StatusCode.Should().Be(HttpStatusCode.NotFound);

        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var persisted = await dbContext.Products
            .IgnoreQueryFilters()
            .AsNoTracking()
            .SingleOrDefaultAsync(p => p.Id == created.Id);

        persisted.Should().NotBeNull();
        persisted!.IsDeleted.Should().BeTrue();
        persisted.StockQty.Should().Be(25);
    }

    [Fact]
    public async Task Seller_ShouldReadProducts_AndReceiveForbiddenOnWriteAndStockAdjustment()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");
        var sellerToken = await LoginAsync(client, "seller@rotasync.dev", "Seller@123");

        var created = await CreateProductAsync(client, adminToken, NextSku(), "Produto Leitura", 19.90m, 10, true);

        var listResponse = await SendAuthorizedAsync(client, HttpMethod.Get, "/api/products?page=1&pageSize=10", sellerToken);
        listResponse.StatusCode.Should().Be(HttpStatusCode.OK);

        var getResponse = await SendAuthorizedAsync(client, HttpMethod.Get, $"/api/products/{created.Id}", sellerToken);
        getResponse.StatusCode.Should().Be(HttpStatusCode.OK);

        var postResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/products",
            sellerToken,
            new { sku = NextSku(), name = "Proibido", price = 10m, stockQty = 1, isActive = true });
        postResponse.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        var putResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/products/{created.Id}",
            sellerToken,
            new { sku = created.Sku, name = "Proibido", price = 15m, isActive = true });
        putResponse.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        var deleteResponse = await SendAuthorizedAsync(client, HttpMethod.Delete, $"/api/products/{created.Id}", sellerToken);
        deleteResponse.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        var adjustResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            $"/api/products/{created.Id}/stock-adjustments",
            sellerToken,
            new { delta = 5, reason = "Sem permissão" });
        adjustResponse.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Create_WithInvalidPriceStockOrFieldLengths_ShouldReturnBadRequestProblemDetails()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var invalidPayloads = new object[]
        {
            new { sku = NextSku(), name = "Preço Zero", price = 0m, stockQty = 5, isActive = true },
            new { sku = NextSku(), name = "Preço Negativo", price = -12.50m, stockQty = 5, isActive = true },
            new { sku = NextSku(), name = "Estoque Negativo", price = 10m, stockQty = -1, isActive = true },
            new { sku = "", name = "Sem SKU", price = 10m, stockQty = 1, isActive = true },
            new { sku = new string('S', 41), name = "SKU Longo", price = 10m, stockQty = 1, isActive = true },
            new { sku = NextSku(), name = new string('P', 151), price = 10m, stockQty = 1, isActive = true }
        };

        foreach (var payload in invalidPayloads)
        {
            var response = await SendAuthorizedAsync(client, HttpMethod.Post, "/api/products", adminToken, payload);

            response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
            response.Content.Headers.ContentType?.MediaType.Should().Be("application/problem+json");

            var body = await response.Content.ReadAsStringAsync();
            using var json = JsonDocument.Parse(body);
            json.RootElement.GetProperty("errors").ValueKind.Should().Be(JsonValueKind.Object);
        }
    }

    [Fact]
    public async Task DuplicateAndConcurrentSkus_ShouldReturnConflict_AndAllowRecreateAfterSoftDelete()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var sku = NextSku();
        var first = await CreateProductAsync(client, adminToken, sku, "Produto Original", 25m, 10, true);

        var duplicateResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/products",
            adminToken,
            new { sku = sku.ToLowerInvariant(), name = "Duplicado", price = 30m, stockQty = 5, isActive = true });
        duplicateResponse.StatusCode.Should().Be(HttpStatusCode.Conflict);

        var deleteResponse = await SendAuthorizedAsync(client, HttpMethod.Delete, $"/api/products/{first.Id}", adminToken);
        deleteResponse.StatusCode.Should().Be(HttpStatusCode.NoContent);

        var recreated = await CreateProductAsync(client, adminToken, sku, "Produto Recadastrado", 35m, 8, true);
        recreated.Id.Should().NotBe(first.Id);
        recreated.Sku.Should().Be(sku);

        using (var scope = factory.Services.CreateScope())
        {
            var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var matches = await dbContext.Products
                .IgnoreQueryFilters()
                .AsNoTracking()
                .Where(p => p.Sku == sku)
                .ToListAsync();

            matches.Should().HaveCount(2);
            matches.Should().ContainSingle(p => p.IsDeleted);
            matches.Should().ContainSingle(p => !p.IsDeleted);
        }

        var raceSku = NextSku();
        var task1 = SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/products",
            adminToken,
            new { sku = raceSku, name = "Corrida 1", price = 10m, stockQty = 2, isActive = true });
        var task2 = SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/products",
            adminToken,
            new { sku = raceSku.ToLowerInvariant(), name = "Corrida 2", price = 12m, stockQty = 3, isActive = true });

        var responses = await Task.WhenAll(task1, task2);
        responses.Select(r => r.StatusCode)
            .Should().BeEquivalentTo([HttpStatusCode.Created, HttpStatusCode.Conflict]);
    }

    [Fact]
    public async Task GetPaged_ShouldSupportCaseInsensitiveSearch_OnlyActiveFilter_AndTotalCount()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var marker = $"BETA{Guid.NewGuid():N}"[..12].ToUpperInvariant();
        var active = await CreateProductAsync(client, adminToken, $"{marker}-01", $"{marker} Ativo", 15m, 10, true);
        await CreateProductAsync(client, adminToken, $"{marker}-02", $"{marker} Inativo", 20m, 5, false);

        var allResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            $"/api/products?search={marker.ToLowerInvariant()}&page=1&pageSize=100",
            adminToken);
        allResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var allResult = (await allResponse.Content.ReadFromJsonAsync<PagedResult<ProductDto>>())!;
        allResult.TotalCount.Should().Be(2);
        allResult.Items.Should().HaveCount(2);

        var onlyActiveResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            $"/api/products?search={marker.ToLowerInvariant()}&onlyActive=true&page=1&pageSize=10",
            adminToken);
        onlyActiveResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var onlyActiveResult = (await onlyActiveResponse.Content.ReadFromJsonAsync<PagedResult<ProductDto>>())!;
        onlyActiveResult.TotalCount.Should().Be(1);
        onlyActiveResult.Items.Should().ContainSingle(p => p.Id == active.Id);

        var invalidPage = await SendAuthorizedAsync(client, HttpMethod.Get, "/api/products?page=0&pageSize=10", adminToken);
        invalidPage.StatusCode.Should().Be(HttpStatusCode.BadRequest);

        var invalidPageSize = await SendAuthorizedAsync(client, HttpMethod.Get, "/api/products?page=1&pageSize=101", adminToken);
        invalidPageSize.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Update_WithExtraStockQtyPropertyInJson_ShouldNotModifyStockQty()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var created = await CreateProductAsync(client, adminToken, NextSku(), "Produto Protegido", 50m, 15, true);

        var updateResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/products/{created.Id}",
            adminToken,
            new
            {
                sku = created.Sku,
                name = "Produto Protegido Atualizado",
                price = 55m,
                stockQty = 999,
                isActive = true
            });

        updateResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var updated = (await updateResponse.Content.ReadFromJsonAsync<ProductDto>())!;
        updated.Name.Should().Be("Produto Protegido Atualizado");
        updated.Price.Should().Be(55m);
        updated.StockQty.Should().Be(15);

        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var persisted = await dbContext.Products.AsNoTracking().SingleAsync(p => p.Id == created.Id);
        persisted.StockQty.Should().Be(15);
    }

    [Fact]
    public async Task AdjustStock_WithInvalidInput_ShouldReturn400_AndNegativeBalanceShouldReturn422WithoutChangingStock()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var created = await CreateProductAsync(client, adminToken, NextSku(), "Produto Estoque", 12m, 5, true);

        var zeroDeltaResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            $"/api/products/{created.Id}/stock-adjustments",
            adminToken,
            new { delta = 0, reason = "Sem variação" });
        zeroDeltaResponse.StatusCode.Should().Be(HttpStatusCode.BadRequest);

        var missingReasonResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            $"/api/products/{created.Id}/stock-adjustments",
            adminToken,
            new { delta = 2, reason = "   " });
        missingReasonResponse.StatusCode.Should().Be(HttpStatusCode.BadRequest);

        var tooLongReasonResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            $"/api/products/{created.Id}/stock-adjustments",
            adminToken,
            new { delta = 2, reason = new string('R', 251) });
        tooLongReasonResponse.StatusCode.Should().Be(HttpStatusCode.BadRequest);

        var negativeResultResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            $"/api/products/{created.Id}/stock-adjustments",
            adminToken,
            new { delta = -6, reason = "Baixa acima do disponível" });

        negativeResultResponse.StatusCode.Should().Be(HttpStatusCode.UnprocessableEntity);
        negativeResultResponse.Content.Headers.ContentType?.MediaType.Should().Be("application/problem+json");

        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var persisted = await dbContext.Products.AsNoTracking().SingleAsync(p => p.Id == created.Id);
        persisted.StockQty.Should().Be(5);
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

    private static async Task<ProductDto> CreateProductAsync(
        HttpClient client,
        string token,
        string sku,
        string name,
        decimal price,
        int stockQty,
        bool isActive)
    {
        var response = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/products",
            token,
            new { sku, name, price, stockQty, isActive });

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<ProductDto>())!;
    }

    private static async Task<HttpResponseMessage> SendAuthorizedAsync(
        HttpClient client,
        HttpMethod method,
        string url,
        string accessToken,
        object? body = null)
    {
        using var request = new HttpRequestMessage(method, url);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        if (body is not null)
        {
            request.Content = JsonContent.Create(body);
        }

        return await client.SendAsync(request);
    }

    private static string NextSku()
    {
        var value = Interlocked.Increment(ref _skuCounter);
        return $"TST-{value:D4}-{Guid.NewGuid():N}"[..20].ToUpperInvariant();
    }
}
