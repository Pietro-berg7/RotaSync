using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RotaSync.Api.IntegrationTests.Fixtures;
using RotaSync.Application.Features.Auth.DTOs;
using RotaSync.Application.Features.Customers.DTOs;
using RotaSync.Application.Features.Products.DTOs;
using RotaSync.Application.Features.Sync.DTOs;
using RotaSync.Infrastructure.Persistence.Context;
using RotaSync.Infrastructure.Persistence.Seeders;

namespace RotaSync.Api.IntegrationTests.Sync;

public sealed class SyncSnapshotEndpointsTests : IClassFixture<PostgresContainerFixture>
{
    private static int _documentSeed = 500_000;

    private readonly PostgresContainerFixture _postgres;

    public SyncSnapshotEndpointsTests(PostgresContainerFixture postgres)
    {
        _postgres = postgres;
    }

    [Fact]
    public async Task GetSnapshot_AfterSeed_ShouldReturn30Customers_38ActiveProducts_AndUtcServerTime_ForBothRoles()
    {
        var clock = new TestTimeProvider();
        await using var factory = CreateFactory(clock);
        await SeedTwiceAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");
        var sellerToken = await LoginAsync(client, "seller@rotasync.dev", "Seller@123");

        var adminSnapshotResponse = await SendAuthorizedAsync(client, HttpMethod.Get, "/api/sync/snapshot", adminToken);
        adminSnapshotResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var adminSnapshot = (await adminSnapshotResponse.Content.ReadFromJsonAsync<CatalogSnapshotDto>())!;

        adminSnapshot.Customers.Should().HaveCount(30);
        adminSnapshot.Products.Should().HaveCount(38);
        adminSnapshot.Products.Should().OnlyContain(p => p.IsActive);
        adminSnapshot.ServerTime.Kind.Should().Be(DateTimeKind.Utc);
        adminSnapshot.ServerTime.Should().BeCloseTo(clock.GetUtcNow().UtcDateTime, TimeSpan.FromSeconds(1));

        var sellerSnapshotResponse = await SendAuthorizedAsync(client, HttpMethod.Get, "/api/sync/snapshot", sellerToken);
        sellerSnapshotResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var sellerSnapshot = (await sellerSnapshotResponse.Content.ReadFromJsonAsync<CatalogSnapshotDto>())!;

        sellerSnapshot.Customers.Should().HaveCount(30);
        sellerSnapshot.Products.Should().HaveCount(38);
        sellerSnapshot.Products.Should().OnlyContain(p => p.IsActive);
        sellerSnapshot.ServerTime.Kind.Should().Be(DateTimeKind.Utc);
    }

    [Fact]
    public async Task GetSnapshot_ShouldExcludeDeactivatedProduct_AndSoftDeletedRecords()
    {
        await using var factory = CreateFactory();
        await SeedTwiceAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");
        var sellerToken = await LoginAsync(client, "seller@rotasync.dev", "Seller@123");

        var sku = $"SNP-{Guid.NewGuid():N}"[..16].ToUpperInvariant();
        Guid? customerId = null;
        Guid? productId = null;

        try
        {
            var createCustomerResponse = await SendAuthorizedAsync(
                client,
                HttpMethod.Post,
                "/api/customers",
                adminToken,
                new
                {
                    name = "Cliente Snapshot Temporario",
                    document = GenerateValidCpf(),
                    email = "snapshot@rotasync.test",
                    phone = "(11) 98888-7777",
                    city = "Belo Horizonte",
                    state = "MG"
                });
            createCustomerResponse.StatusCode.Should().Be(HttpStatusCode.Created);
            var customer = (await createCustomerResponse.Content.ReadFromJsonAsync<CustomerDto>())!;
            customerId = customer.Id;

            var createProductResponse = await SendAuthorizedAsync(
                client,
                HttpMethod.Post,
                "/api/products",
                adminToken,
                new
                {
                    sku,
                    name = "Produto Snapshot Temporario",
                    price = 29.90m,
                    stockQty = 12,
                    isActive = true
                });
            createProductResponse.StatusCode.Should().Be(HttpStatusCode.Created);
            var product = (await createProductResponse.Content.ReadFromJsonAsync<ProductDto>())!;
            productId = product.Id;

            var beforeSnapshot = await GetSnapshotAsync(client, sellerToken);
            beforeSnapshot.Customers.Should().Contain(c => c.Id == customer.Id);
            beforeSnapshot.Products.Should().Contain(p => p.Id == product.Id);

            var deactivateResponse = await SendAuthorizedAsync(
                client,
                HttpMethod.Put,
                $"/api/products/{product.Id}",
                adminToken,
                new
                {
                    sku = product.Sku,
                    name = product.Name,
                    price = product.Price,
                    isActive = false
                });
            deactivateResponse.StatusCode.Should().Be(HttpStatusCode.OK);

            var deleteCustomerResponse = await SendAuthorizedAsync(
                client,
                HttpMethod.Delete,
                $"/api/customers/{customer.Id}",
                adminToken);
            deleteCustomerResponse.StatusCode.Should().Be(HttpStatusCode.NoContent);

            var afterSnapshot = await GetSnapshotAsync(client, sellerToken);
            afterSnapshot.Customers.Should().NotContain(c => c.Id == customer.Id);
            afterSnapshot.Products.Should().NotContain(p => p.Id == product.Id);

            using var scope = factory.Services.CreateScope();
            var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var deletedCustomer = await dbContext.Customers.IgnoreQueryFilters().AsNoTracking().SingleOrDefaultAsync(c => c.Id == customer.Id);
            deletedCustomer.Should().NotBeNull();
            deletedCustomer!.IsDeleted.Should().BeTrue();
        }
        finally
        {
            using var scope = factory.Services.CreateScope();
            var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();

            if (customerId.HasValue)
            {
                await dbContext.Customers.IgnoreQueryFilters().Where(c => c.Id == customerId.Value).ExecuteDeleteAsync();
            }

            if (productId.HasValue)
            {
                await dbContext.Products.IgnoreQueryFilters().Where(p => p.Id == productId.Value).ExecuteDeleteAsync();
            }
        }
    }

    private RotaSyncWebApplicationFactory CreateFactory(TimeProvider? timeProvider = null) =>
        new(
            _postgres.ConnectionString,
            autoMigrate: true,
            autoSeed: false,
            timeProvider: timeProvider,
            loginPermitLimit: 1000,
            trustPrivateNetworks: false);

    private static async Task SeedTwiceAsync(RotaSyncWebApplicationFactory factory)
    {
        using var scope = factory.Services.CreateScope();
        var seeder = scope.ServiceProvider.GetRequiredService<DatabaseSeeder>();
        await seeder.SeedAsync();
        await seeder.SeedAsync();
    }

    private static async Task<string> LoginAsync(HttpClient client, string email, string password)
    {
        var response = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest(email, password));
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        var auth = (await response.Content.ReadFromJsonAsync<AuthResponse>())!;
        return auth.AccessToken;
    }

    private static async Task<CatalogSnapshotDto> GetSnapshotAsync(HttpClient client, string token)
    {
        var response = await SendAuthorizedAsync(client, HttpMethod.Get, "/api/sync/snapshot", token);
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        return (await response.Content.ReadFromJsonAsync<CatalogSnapshotDto>())!;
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

    private static string GenerateValidCpf()
    {
        var seed = Interlocked.Increment(ref _documentSeed);
        var digits = new int[11];
        var baseNumber = 300_000_000 + seed;
        for (var i = 8; i >= 0; i--)
        {
            digits[i] = baseNumber % 10;
            baseNumber /= 10;
        }

        digits[9] = CalculateCpfDigit(digits, 9, 10);
        digits[10] = CalculateCpfDigit(digits, 10, 11);
        return string.Concat(digits);
    }

    private static int CalculateCpfDigit(int[] digits, int length, int startWeight)
    {
        var sum = 0;
        for (var i = 0; i < length; i++)
        {
            sum += digits[i] * (startWeight - i);
        }

        var remainder = sum % 11;
        return remainder < 2 ? 0 : 11 - remainder;
    }
}
