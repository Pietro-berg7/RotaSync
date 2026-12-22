using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RotaSync.Api.IntegrationTests.Fixtures;
using RotaSync.Application.Features.Auth.DTOs;
using RotaSync.Application.Features.Orders.DTOs;
using RotaSync.Application.Features.Sellers.DTOs;
using RotaSync.Application.Features.Users.DTOs;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Orders.Enums;
using RotaSync.Domain.Users.ValueObjects;
using RotaSync.Infrastructure.Persistence.Context;
using RotaSync.Infrastructure.Persistence.Seeders;

namespace RotaSync.Api.IntegrationTests.Orders;

public sealed class OrderUpdateAndDeleteTests : IClassFixture<PostgresContainerFixture>
{
    private static int _skuCounter;

    private readonly PostgresContainerFixture _postgres;

    public OrderUpdateAndDeleteTests(PostgresContainerFixture postgres)
    {
        _postgres = postgres;
    }

    [Fact]
    public async Task Put_OnPendingOrder_ShouldRecalculateTotals_PreserveIdentityFields_AndIncrementVersionEvenWhenOnlyItemsChange()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var sellerEmail = UniqueEmail("upd-seller");
        var seller = await CreateSellerAsync(client, adminAuth.AccessToken, "Vendedor Update", sellerEmail, "Password@123");
        await GrantFullAccessAsync(client, adminAuth.AccessToken, seller);
        var sellerAuth = await LoginAsync(client, sellerEmail, "Password@123");

        var customerId = await GetFirstActiveCustomerIdAsync(factory);
        var product1 = await CreateProductAsync(client, adminAuth.AccessToken, NextSku(), "Prod 1", 40.00m, 100);
        var product2 = await CreateProductAsync(client, adminAuth.AccessToken, NextSku(), "Prod 2", 15.50m, 100);

        var clientRequestId = Guid.NewGuid();
        var createdAtDevice = new DateTime(2026, 12, 20, 14, 30, 0, DateTimeKind.Utc);
        var createResp = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/orders",
            sellerAuth.AccessToken,
            new
            {
                clientRequestId,
                customerId,
                createdAtDevice,
                notes = "Nota inicial",
                items = new[] { new { productId = product1.Id, quantity = 2 } }
            });
        createResp.StatusCode.Should().Be(HttpStatusCode.Created);
        var created = (await createResp.Content.ReadFromJsonAsync<OrderDto>())!;
        created.Total.Should().Be(80.00m);

        // Update ONLY items (same customerId, same notes), send tampered unitPrice
        var updateResp = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/orders/{created.Id}",
            sellerAuth.AccessToken,
            new
            {
                customerId,
                version = created.Version,
                notes = "Nota inicial",
                items = new object[]
                {
                    new { productId = product1.Id, quantity = 1, unitPrice = 0.01m },
                    new { productId = product2.Id, quantity = 4, unitPrice = 0.01m }
                }
            });
        updateResp.StatusCode.Should().Be(HttpStatusCode.OK);
        var updated = (await updateResp.Content.ReadFromJsonAsync<OrderDto>())!;

        updated.Id.Should().Be(created.Id);
        updated.SellerId.Should().Be(created.SellerId);
        updated.Number.Should().Be(created.Number);
        updated.ClientRequestId.Should().Be(clientRequestId);
        updated.CreatedAtDevice.Should().Be(created.CreatedAtDevice);
        updated.Status.Should().Be("Pending");
        updated.Total.Should().Be(102.00m);
        updated.Version.Should().NotBe(created.Version);
        updated.Items.Should().HaveCount(2);
        updated.Items.Single(i => i.ProductId == product1.Id).UnitPrice.Should().Be(40.00m);
        updated.Items.Single(i => i.ProductId == product2.Id).UnitPrice.Should().Be(15.50m);

        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var audit = await dbContext.AuditLogs.AsNoTracking()
            .SingleAsync(a => a.Entity == "Order" && a.EntityId == created.Id && a.Action == "OrderUpdated");
        audit.UserId.Should().Be(seller.Id);
    }

    [Fact]
    public async Task StaleVersion_OnPutOrDeleteAfterApprove_ShouldReturn409_WithoutAlteringItemsStatusOrStock()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var sellerEmail = UniqueEmail("stale-seller");
        var seller = await CreateSellerAsync(client, adminAuth.AccessToken, "Vendedor Stale", sellerEmail, "Password@123");
        await GrantFullAccessAsync(client, adminAuth.AccessToken, seller);
        var sellerAuth = await LoginAsync(client, sellerEmail, "Password@123");

        var customerId = await GetFirstActiveCustomerIdAsync(factory);
        var product1 = await CreateProductAsync(client, adminAuth.AccessToken, NextSku(), "Prod Stale 1", 25.00m, 50);
        var product2 = await CreateProductAsync(client, adminAuth.AccessToken, NextSku(), "Prod Stale 2", 10.00m, 50);

        var order = await CreateOrderAsync(client, sellerAuth.AccessToken, customerId, [(product1.Id, 4)]);
        var initialVersion = order.Version;

        // Admin approves the order (status becomes Approved, stock becomes 46, version bumps)
        var approveResp = await SendAuthorizedAsync(
            client, HttpMethod.Post, $"/api/orders/{order.Id}/approve", adminAuth.AccessToken, new { version = initialVersion });
        approveResp.StatusCode.Should().Be(HttpStatusCode.OK);
        (await GetProductStockAsync(factory, product1.Id)).Should().Be(46);

        // Seller sends PUT with stale version
        var stalePutResp = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/orders/{order.Id}",
            sellerAuth.AccessToken,
            new
            {
                customerId,
                version = initialVersion,
                items = new[] { new { productId = product2.Id, quantity = 10 } }
            });
        stalePutResp.StatusCode.Should().Be(HttpStatusCode.Conflict);

        // Seller sends DELETE with stale version
        var staleDeleteResp = await SendAuthorizedAsync(
            client,
            HttpMethod.Delete,
            $"/api/orders/{order.Id}?version={initialVersion}",
            sellerAuth.AccessToken);
        staleDeleteResp.StatusCode.Should().Be(HttpStatusCode.Conflict);

        // Verify order status, items, and stock remain untouched
        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var persisted = await dbContext.Orders.AsNoTracking().Include(o => o.Items).SingleAsync(o => o.Id == order.Id);
        persisted.Status.Should().Be(OrderStatus.Approved);
        persisted.IsDeleted.Should().BeFalse();
        persisted.Items.Should().ContainSingle(i => i.ProductId == product1.Id && i.Quantity == 4);
        (await GetProductStockAsync(factory, product1.Id)).Should().Be(46);
        (await GetProductStockAsync(factory, product2.Id)).Should().Be(50);
    }

    [Fact]
    public async Task Delete_OnPendingOrder_ShouldSoftDeleteWithoutCancelingOrTouchingStock_AndBlockSameSellerRecreate()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var s1Email = UniqueEmail("del-s1");
        var s2Email = UniqueEmail("del-s2");
        var seller1 = await CreateSellerAsync(client, adminAuth.AccessToken, "Seller Delete 1", s1Email, "Password@123");
        await GrantFullAccessAsync(client, adminAuth.AccessToken, seller1);
        await CreateSellerAsync(client, adminAuth.AccessToken, "Seller Delete 2", s2Email, "Password@123");

        var s1Auth = await LoginAsync(client, s1Email, "Password@123");
        var s2Auth = await LoginAsync(client, s2Email, "Password@123");

        var customerId = await GetFirstActiveCustomerIdAsync(factory);
        var product = await CreateProductAsync(client, adminAuth.AccessToken, NextSku(), "Prod Delete", 30.00m, 40);

        var sharedClientRequestId = Guid.NewGuid();
        var createResp = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/orders",
            s1Auth.AccessToken,
            new
            {
                clientRequestId = sharedClientRequestId,
                customerId,
                createdAtDevice = DateTime.UtcNow,
                items = new[] { new { productId = product.Id, quantity = 3 } }
            });
        createResp.StatusCode.Should().Be(HttpStatusCode.Created);
        var order = (await createResp.Content.ReadFromJsonAsync<OrderDto>())!;

        // DELETE without version returns 400
        var missingVersionResp = await SendAuthorizedAsync(client, HttpMethod.Delete, $"/api/orders/{order.Id}", s1Auth.AccessToken);
        missingVersionResp.StatusCode.Should().Be(HttpStatusCode.BadRequest);

        // DELETE with valid version soft-deletes Pending order
        var deleteResp = await SendAuthorizedAsync(
            client, HttpMethod.Delete, $"/api/orders/{order.Id}?version={order.Version}", s1Auth.AccessToken);
        deleteResp.StatusCode.Should().Be(HttpStatusCode.NoContent);

        // GET returns 404 and list hides it
        (await SendAuthorizedAsync(client, HttpMethod.Get, $"/api/orders/{order.Id}", s1Auth.AccessToken))
            .StatusCode.Should().Be(HttpStatusCode.NotFound);

        var listResp = await SendAuthorizedAsync(client, HttpMethod.Get, "/api/orders?page=1&pageSize=100", s1Auth.AccessToken);
        listResp.StatusCode.Should().Be(HttpStatusCode.OK);
        using (var listDoc = JsonDocument.Parse(await listResp.Content.ReadAsStringAsync()))
        {
            listDoc.RootElement.GetProperty("items").EnumerateArray()
                .Select(i => i.GetProperty("id").GetGuid())
                .Should().NotContain(order.Id);
        }

        // Database still has Status = Pending, IsDeleted = true, stock untouched
        using (var scope = factory.Services.CreateScope())
        {
            var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var persisted = await dbContext.Orders.IgnoreQueryFilters().AsNoTracking().SingleAsync(o => o.Id == order.Id);
            persisted.IsDeleted.Should().BeTrue();
            persisted.Status.Should().Be(OrderStatus.Pending);

            var audit = await dbContext.AuditLogs.AsNoTracking()
                .SingleAsync(a => a.Entity == "Order" && a.EntityId == order.Id && a.Action == "OrderDeleted");
            audit.UserId.Should().Be(seller1.Id);
        }
        (await GetProductStockAsync(factory, product.Id)).Should().Be(40);

        // Same seller re-sending deleted ClientRequestId gets 409 ORDER_DELETED
        var recreateSameSeller = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/orders",
            s1Auth.AccessToken,
            new
            {
                clientRequestId = sharedClientRequestId,
                customerId,
                createdAtDevice = DateTime.UtcNow,
                items = new[] { new { productId = product.Id, quantity = 1 } }
            });
        recreateSameSeller.StatusCode.Should().Be(HttpStatusCode.Conflict);
        using (var errDoc = JsonDocument.Parse(await recreateSameSeller.Content.ReadAsStringAsync()))
        {
            errDoc.RootElement.GetProperty("code").GetString().Should().Be(ConflictCodes.OrderDeleted);
        }

        // Different seller using the SAME ClientRequestId succeeds (201)
        var createOtherSeller = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/orders",
            s2Auth.AccessToken,
            new
            {
                clientRequestId = sharedClientRequestId,
                customerId,
                createdAtDevice = DateTime.UtcNow,
                items = new[] { new { productId = product.Id, quantity = 2 } }
            });
        createOtherSeller.StatusCode.Should().Be(HttpStatusCode.Created);
    }

    [Fact]
    public async Task ApprovedInvoicedAndCanceledOrders_ShouldRejectPutAndDeleteWith409()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var customerId = await GetFirstActiveCustomerIdAsync(factory);
        var product = await CreateProductAsync(client, adminAuth.AccessToken, NextSku(), "Prod Status Guard", 20.00m, 100);

        // Approved
        var approved = await CreateOrderAsync(client, adminAuth.AccessToken, customerId, [(product.Id, 1)]);
        var approvedResp = await SendAuthorizedAsync(client, HttpMethod.Post, $"/api/orders/{approved.Id}/approve", adminAuth.AccessToken, new { version = approved.Version });
        approvedResp.StatusCode.Should().Be(HttpStatusCode.OK);
        var approvedOrder = (await approvedResp.Content.ReadFromJsonAsync<OrderDto>())!;
        await AssertPutAndDeleteReturn409Async(client, adminAuth.AccessToken, approvedOrder.Id, approvedOrder.Version, customerId, product.Id);

        // Invoiced
        var invoiced = await CreateOrderAsync(client, adminAuth.AccessToken, customerId, [(product.Id, 1)]);
        var invApprove = (await (await SendAuthorizedAsync(client, HttpMethod.Post, $"/api/orders/{invoiced.Id}/approve", adminAuth.AccessToken, new { version = invoiced.Version }))
            .Content.ReadFromJsonAsync<OrderDto>())!;
        var invoicedResp = await SendAuthorizedAsync(client, HttpMethod.Post, $"/api/orders/{invoiced.Id}/invoice", adminAuth.AccessToken, new { version = invApprove.Version });
        invoicedResp.StatusCode.Should().Be(HttpStatusCode.OK);
        var invoicedOrder = (await invoicedResp.Content.ReadFromJsonAsync<OrderDto>())!;
        await AssertPutAndDeleteReturn409Async(client, adminAuth.AccessToken, invoicedOrder.Id, invoicedOrder.Version, customerId, product.Id);

        // Canceled
        var canceled = await CreateOrderAsync(client, adminAuth.AccessToken, customerId, [(product.Id, 1)]);
        var canceledResp = await SendAuthorizedAsync(client, HttpMethod.Post, $"/api/orders/{canceled.Id}/cancel", adminAuth.AccessToken, new { version = canceled.Version });
        canceledResp.StatusCode.Should().Be(HttpStatusCode.OK);
        var canceledOrder = (await canceledResp.Content.ReadFromJsonAsync<OrderDto>())!;
        await AssertPutAndDeleteReturn409Async(client, adminAuth.AccessToken, canceledOrder.Id, canceledOrder.Version, customerId, product.Id);
    }

    private static async Task AssertPutAndDeleteReturn409Async(
        HttpClient client,
        string token,
        Guid orderId,
        uint version,
        Guid customerId,
        Guid productId)
    {
        var putResp = await SendAuthorizedAsync(client, HttpMethod.Put, $"/api/orders/{orderId}", token, new
        {
            customerId,
            version,
            items = new[] { new { productId, quantity = 5 } }
        });
        putResp.StatusCode.Should().Be(HttpStatusCode.Conflict);
        using (var doc = JsonDocument.Parse(await putResp.Content.ReadAsStringAsync()))
        {
            doc.RootElement.GetProperty("code").GetString().Should().Be(ConflictCodes.InvalidOrderTransition);
        }

        var delResp = await SendAuthorizedAsync(client, HttpMethod.Delete, $"/api/orders/{orderId}?version={version}", token);
        delResp.StatusCode.Should().Be(HttpStatusCode.Conflict);
        using (var doc = JsonDocument.Parse(await delResp.Content.ReadAsStringAsync()))
        {
            doc.RootElement.GetProperty("code").GetString().Should().Be(ConflictCodes.InvalidOrderTransition);
        }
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

    private static async Task<AuthResponse> LoginAsync(HttpClient client, string email, string password)
    {
        var response = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest(email, password));
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        return (await response.Content.ReadFromJsonAsync<AuthResponse>())!;
    }

    private static async Task<SellerDto> CreateSellerAsync(
        HttpClient client,
        string adminToken,
        string name,
        string email,
        string password)
    {
        var response = await SendAuthorizedAsync(client, HttpMethod.Post, "/api/sellers", adminToken, new { name, email, password });
        response.StatusCode.Should().Be(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<SellerDto>())!;
    }

    private static async Task GrantFullAccessAsync(HttpClient client, string adminToken, SellerDto seller)
    {
        var response = await SendAuthorizedAsync(client, HttpMethod.Put, $"/api/sellers/{seller.Id}", adminToken, new
        {
            name = seller.Name,
            email = seller.Email,
            isActive = seller.IsActive,
            permissions = UserPermissionsDto.FromDomain(UserPermissions.FullAccess())
        });
        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    private static async Task<Guid> GetFirstActiveCustomerIdAsync(RotaSyncWebApplicationFactory factory)
    {
        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        return await dbContext.Customers.AsNoTracking().Select(c => c.Id).FirstAsync();
    }

    private static async Task<(Guid Id, string Sku, uint Version)> CreateProductAsync(
        HttpClient client,
        string token,
        string sku,
        string name,
        decimal price,
        int stockQty)
    {
        var resp = await SendAuthorizedAsync(client, HttpMethod.Post, "/api/products", token, new { sku, name, price, stockQty, isActive = true });
        resp.StatusCode.Should().Be(HttpStatusCode.Created);
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync());
        var root = doc.RootElement;
        return (root.GetProperty("id").GetGuid(), root.GetProperty("sku").GetString()!, root.GetProperty("version").GetUInt32());
    }

    private static async Task<OrderDto> CreateOrderAsync(
        HttpClient client,
        string token,
        Guid customerId,
        IReadOnlyList<(Guid ProductId, int Quantity)> items)
    {
        var resp = await SendAuthorizedAsync(client, HttpMethod.Post, "/api/orders", token, new
        {
            clientRequestId = Guid.NewGuid(),
            customerId,
            createdAtDevice = DateTime.UtcNow,
            items = items.Select(i => new { productId = i.ProductId, quantity = i.Quantity }).ToArray()
        });
        resp.StatusCode.Should().Be(HttpStatusCode.Created);
        return (await resp.Content.ReadFromJsonAsync<OrderDto>())!;
    }

    private static async Task<int> GetProductStockAsync(RotaSyncWebApplicationFactory factory, Guid productId)
    {
        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        return await dbContext.Products.AsNoTracking().Where(p => p.Id == productId).Select(p => p.StockQty).SingleAsync();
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

    private static string UniqueEmail(string prefix) =>
        $"{prefix}.{Guid.NewGuid():N}@rotasync.test".ToLowerInvariant();

    private static string NextSku()
    {
        var value = Interlocked.Increment(ref _skuCounter);
        return $"UOD-{value:D4}-{Guid.NewGuid():N}"[..20].ToUpperInvariant();
    }
}
