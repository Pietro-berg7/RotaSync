using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RotaSync.Api.IntegrationTests.Fixtures;
using RotaSync.Application.Features.Auth.DTOs;
using RotaSync.Application.Features.Sellers.DTOs;
using RotaSync.Application.Features.Users.DTOs;
using RotaSync.Domain.Users.ValueObjects;
using RotaSync.Infrastructure.Persistence.Context;
using RotaSync.Infrastructure.Persistence.Seeders;

namespace RotaSync.Api.IntegrationTests.Permissions;

public sealed class SellerPermissionsEndpointsTests : IClassFixture<PostgresContainerFixture>
{
    private static int _counter;

    private readonly PostgresContainerFixture _postgres;

    public SellerPermissionsEndpointsTests(PostgresContainerFixture postgres)
    {
        _postgres = postgres;
    }

    public static TheoryData<string, string> AllTwelvePermissions() => new()
    {
        { "orders", "read" },
        { "orders", "create" },
        { "orders", "update" },
        { "orders", "delete" },
        { "products", "read" },
        { "products", "create" },
        { "products", "update" },
        { "products", "delete" },
        { "customers", "read" },
        { "customers", "create" },
        { "customers", "update" },
        { "customers", "delete" }
    };

    [Theory]
    [MemberData(nameof(AllTwelvePermissions))]
    public async Task PermissionMatrix_ShouldAllowWhenGranted_AndReturn403WhenDenied(string resource, string action)
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var email = UniqueEmail($"perm-{resource}-{action}");
        var seller = await CreateSellerAsync(client, adminAuth.AccessToken, "Vendedor Matriz", email, "Password@123");
        var sellerAuth = await LoginAsync(client, email, "Password@123");

        var customerId = await GetFirstActiveCustomerIdAsync(factory);
        var productForOrder = await CreateProductAsync(client, adminAuth.AccessToken, NextSku(), "Produto Matriz", 25m, 50);
        var targetOrder = await CreateOrderAsync(client, sellerAuth.AccessToken, customerId, [(productForOrder.Id, 2)]);
        var targetProduct = await CreateProductAsync(client, adminAuth.AccessToken, NextSku(), "Alvo Produto", 15m, 20);
        var targetCustomer = await CreateCustomerAsync(client, adminAuth.AccessToken);

        var (allowPermissions, denyPermissions) = BuildAllowDenyMatrices(resource, action);

        // 1. Allowed -> 2xx
        await UpdateSellerPermissionsAsync(client, adminAuth.AccessToken, seller, allowPermissions);
        var allowedResp = await InvokeEndpointForPermissionAsync(
            client, sellerAuth.AccessToken, resource, action, customerId, productForOrder.Id, targetOrder, targetProduct, targetCustomer);
        ((int)allowedResp.StatusCode).Should().BeInRange(200, 299, $"Expected 2xx for allowed {resource}.{action}, got {allowedResp.StatusCode}: {await allowedResp.Content.ReadAsStringAsync()}");

        // 2. Denied -> 403 using the SAME JWT issued before revocation
        await UpdateSellerPermissionsAsync(client, adminAuth.AccessToken, seller, denyPermissions);
        var deniedResp = await InvokeEndpointForPermissionAsync(
            client, sellerAuth.AccessToken, resource, action, customerId, productForOrder.Id, targetOrder, targetProduct, targetCustomer);
        deniedResp.StatusCode.Should().Be(HttpStatusCode.Forbidden, $"Expected 403 for denied {resource}.{action}");
    }

    [Fact]
    public async Task RevokingAction_ShouldBlockNextCallWithSameJwt()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var email = UniqueEmail("revoke-same-jwt");
        var seller = await CreateSellerAsync(client, adminAuth.AccessToken, "Vendedor Revoke", email, "Password@123");
        var sellerAuth = await LoginAsync(client, email, "Password@123");
        var staleJwt = sellerAuth.AccessToken;

        // Initially default seller can read customers
        var beforeResp = await SendAuthorizedAsync(client, HttpMethod.Get, "/api/customers", staleJwt);
        beforeResp.StatusCode.Should().Be(HttpStatusCode.OK);

        // Admin revokes everything
        await UpdateSellerPermissionsAsync(client, adminAuth.AccessToken, seller, UserPermissions.None());

        // Same JWT must now be blocked with 403
        var afterResp = await SendAuthorizedAsync(client, HttpMethod.Get, "/api/customers", staleJwt);
        afterResp.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task InvalidDependencyOrUnknownProperty_ShouldReturn400()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var email = UniqueEmail("invalid-matrix");
        var seller = await CreateSellerAsync(client, adminAuth.AccessToken, "Vendedor Inválido", email, "Password@123");

        // Dependency violation: orders.create without customers.read
        var depViolation = new UserPermissions(
            Orders: new ResourcePermissions(Read: true, Create: true, Update: false, Delete: false),
            Products: new ResourcePermissions(Read: true, Create: false, Update: false, Delete: false),
            Customers: new ResourcePermissions(Read: false, Create: false, Update: false, Delete: false));

        var depResp = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/sellers/{seller.Id}",
            adminAuth.AccessToken,
            new
            {
                name = seller.Name,
                email = seller.Email,
                isActive = true,
                permissions = UserPermissionsDto.FromDomain(depViolation)
            });
        depResp.StatusCode.Should().Be(HttpStatusCode.BadRequest);

        // Dependency violation: products.update without products.read
        var prodDepViolation = new UserPermissions(
            Orders: new ResourcePermissions(Read: true, Create: false, Update: false, Delete: false),
            Products: new ResourcePermissions(Read: false, Create: false, Update: true, Delete: false),
            Customers: new ResourcePermissions(Read: true, Create: false, Update: false, Delete: false));

        var prodDepResp = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/sellers/{seller.Id}",
            adminAuth.AccessToken,
            new
            {
                name = seller.Name,
                email = seller.Email,
                isActive = true,
                permissions = UserPermissionsDto.FromDomain(prodDepViolation)
            });
        prodDepResp.StatusCode.Should().Be(HttpStatusCode.BadRequest);

        // Unknown JSON property inside resource group
        var unknownPropJson = $$"""
            {
              "name": "{{seller.Name}}",
              "email": "{{seller.Email}}",
              "isActive": true,
              "permissions": {
                "orders": { "read": true, "create": false, "update": false, "delete": false, "approve": true },
                "products": { "read": true, "create": false, "update": false, "delete": false },
                "customers": { "read": true, "create": false, "update": false, "delete": false }
              }
            }
            """;
        var unknownPropResp = await SendRawJsonAuthorizedAsync(client, HttpMethod.Put, $"/api/sellers/{seller.Id}", adminAuth.AccessToken, unknownPropJson);
        unknownPropResp.StatusCode.Should().Be(HttpStatusCode.BadRequest);

        // Unknown JSON resource group inside permissions
        var unknownGroupJson = $$"""
            {
              "name": "{{seller.Name}}",
              "email": "{{seller.Email}}",
              "isActive": true,
              "permissions": {
                "orders": { "read": true, "create": false, "update": false, "delete": false },
                "products": { "read": true, "create": false, "update": false, "delete": false },
                "customers": { "read": true, "create": false, "update": false, "delete": false },
                "dashboard": { "read": true, "create": false, "update": false, "delete": false }
              }
            }
            """;
        var unknownGroupResp = await SendRawJsonAuthorizedAsync(client, HttpMethod.Put, $"/api/sellers/{seller.Id}", adminAuth.AccessToken, unknownGroupJson);
        unknownGroupResp.StatusCode.Should().Be(HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Seller_CannotUpdateOwnPermissions()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var email = UniqueEmail("self-update");
        var seller = await CreateSellerAsync(client, adminAuth.AccessToken, "Vendedor Self", email, "Password@123");
        var sellerAuth = await LoginAsync(client, email, "Password@123");

        var resp = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/sellers/{seller.Id}",
            sellerAuth.AccessToken,
            new
            {
                name = seller.Name,
                email = seller.Email,
                isActive = true,
                permissions = UserPermissionsDto.FromDomain(UserPermissions.FullAccess())
            });

        resp.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task SellerWithAllTwelvePermissions_StillRespectsOwnershipAndAdminOnlyBoundaries()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var s1Email = UniqueEmail("full-seller-1");
        var s2Email = UniqueEmail("full-seller-2");
        var seller1 = await CreateSellerAsync(client, adminAuth.AccessToken, "Seller Full 1", s1Email, "Password@123");
        await CreateSellerAsync(client, adminAuth.AccessToken, "Seller Full 2", s2Email, "Password@123");

        await UpdateSellerPermissionsAsync(client, adminAuth.AccessToken, seller1, UserPermissions.FullAccess());

        var s1Auth = await LoginAsync(client, s1Email, "Password@123");
        var s2Auth = await LoginAsync(client, s2Email, "Password@123");

        var customerId = await GetFirstActiveCustomerIdAsync(factory);
        var product = await CreateProductAsync(client, adminAuth.AccessToken, NextSku(), "Prod Guard", 10m, 50);

        var s1Order = await CreateOrderAsync(client, s1Auth.AccessToken, customerId, [(product.Id, 1)]);
        var s2Order = await CreateOrderAsync(client, s2Auth.AccessToken, customerId, [(product.Id, 2)]);

        // Cannot see, edit, or delete another seller's order
        (await SendAuthorizedAsync(client, HttpMethod.Get, $"/api/orders/{s2Order.Id}", s1Auth.AccessToken))
            .StatusCode.Should().Be(HttpStatusCode.Forbidden);

        (await SendAuthorizedAsync(client, HttpMethod.Put, $"/api/orders/{s2Order.Id}", s1Auth.AccessToken, new
        {
            customerId,
            version = s2Order.Version,
            items = new[] { new { productId = product.Id, quantity = 3 } }
        })).StatusCode.Should().Be(HttpStatusCode.Forbidden);

        (await SendAuthorizedAsync(client, HttpMethod.Delete, $"/api/orders/{s2Order.Id}?version={s2Order.Version}", s1Auth.AccessToken))
            .StatusCode.Should().Be(HttpStatusCode.Forbidden);

        // Cannot adjust stock
        (await SendAuthorizedAsync(client, HttpMethod.Post, $"/api/products/{product.Id}/stock-adjustments", s1Auth.AccessToken, new
        {
            delta = 5,
            reason = "Tentativa indevida",
            version = product.Version
        })).StatusCode.Should().Be(HttpStatusCode.Forbidden);

        // Cannot approve/invoice/cancel even own order
        (await SendAuthorizedAsync(client, HttpMethod.Post, $"/api/orders/{s1Order.Id}/approve", s1Auth.AccessToken, new { version = s1Order.Version }))
            .StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await SendAuthorizedAsync(client, HttpMethod.Post, $"/api/orders/{s1Order.Id}/invoice", s1Auth.AccessToken, new { version = s1Order.Version }))
            .StatusCode.Should().Be(HttpStatusCode.Forbidden);
        (await SendAuthorizedAsync(client, HttpMethod.Post, $"/api/orders/{s1Order.Id}/cancel", s1Auth.AccessToken, new { version = s1Order.Version }))
            .StatusCode.Should().Be(HttpStatusCode.Forbidden);

        // Cannot manage sellers
        (await SendAuthorizedAsync(client, HttpMethod.Get, "/api/sellers", s1Auth.AccessToken))
            .StatusCode.Should().Be(HttpStatusCode.Forbidden);

        // Cannot access dashboard
        (await SendAuthorizedAsync(client, HttpMethod.Get, "/api/dashboard/summary?from=2026-01-01&to=2026-12-31", s1Auth.AccessToken))
            .StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task SellerCreatingProduct_ShouldAlwaysStoreStockQtyZero()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var email = UniqueEmail("prod-stock-zero");
        var seller = await CreateSellerAsync(client, adminAuth.AccessToken, "Seller Product", email, "Password@123");
        await UpdateSellerPermissionsAsync(client, adminAuth.AccessToken, seller, UserPermissions.FullAccess());

        var sellerAuth = await LoginAsync(client, email, "Password@123");

        var createResp = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/products",
            sellerAuth.AccessToken,
            new
            {
                sku = NextSku(),
                name = "Produto criado por vendedor",
                price = 99.90m,
                stockQty = 500,
                isActive = true
            });

        createResp.StatusCode.Should().Be(HttpStatusCode.Created);
        using var doc = JsonDocument.Parse(await createResp.Content.ReadAsStringAsync());
        doc.RootElement.GetProperty("stockQty").GetInt32().Should().Be(0);
    }

    [Fact]
    public async Task SyncSnapshot_ShouldReturnEmptyListsForRevokedPermissions_WhileKeepingServerTime()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var email = UniqueEmail("sync-perms");
        var seller = await CreateSellerAsync(client, adminAuth.AccessToken, "Seller Sync", email, "Password@123");
        var sellerAuth = await LoginAsync(client, email, "Password@123");

        // Revoke customers.read, keep products.read
        await UpdateSellerPermissionsAsync(client, adminAuth.AccessToken, seller, new UserPermissions(
            Orders: new ResourcePermissions(Read: false, Create: false, Update: false, Delete: false),
            Products: new ResourcePermissions(Read: true, Create: false, Update: false, Delete: false),
            Customers: new ResourcePermissions(Read: false, Create: false, Update: false, Delete: false)));

        var resp1 = await SendAuthorizedAsync(client, HttpMethod.Get, "/api/sync/snapshot", sellerAuth.AccessToken);
        resp1.StatusCode.Should().Be(HttpStatusCode.OK);
        using (var doc = JsonDocument.Parse(await resp1.Content.ReadAsStringAsync()))
        {
            doc.RootElement.GetProperty("serverTime").GetString().Should().NotBeNullOrWhiteSpace();
            doc.RootElement.GetProperty("customers").GetArrayLength().Should().Be(0);
            doc.RootElement.GetProperty("products").GetArrayLength().Should().BeGreaterThan(0);
        }

        // Revoke products.read too
        await UpdateSellerPermissionsAsync(client, adminAuth.AccessToken, seller, UserPermissions.None());

        var resp2 = await SendAuthorizedAsync(client, HttpMethod.Get, "/api/sync/snapshot", sellerAuth.AccessToken);
        resp2.StatusCode.Should().Be(HttpStatusCode.OK);
        using (var doc = JsonDocument.Parse(await resp2.Content.ReadAsStringAsync()))
        {
            doc.RootElement.GetProperty("serverTime").GetString().Should().NotBeNullOrWhiteSpace();
            doc.RootElement.GetProperty("customers").GetArrayLength().Should().Be(0);
            doc.RootElement.GetProperty("products").GetArrayLength().Should().Be(0);
        }
    }

    [Fact]
    public async Task OmittingPermissionsOnUpdate_AndRerunningUserSeeder_ShouldPreserveMatrixAndIsolateOtherSellers()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var s1Email = UniqueEmail("preserve-1");
        var s2Email = UniqueEmail("preserve-2");
        var seller1 = await CreateSellerAsync(client, adminAuth.AccessToken, "Preserve One", s1Email, "Password@123");
        var seller2 = await CreateSellerAsync(client, adminAuth.AccessToken, "Preserve Two", s2Email, "Password@123");

        var customMatrix = new UserPermissions(
            Orders: new ResourcePermissions(Read: true, Create: true, Update: true, Delete: false),
            Products: new ResourcePermissions(Read: true, Create: true, Update: false, Delete: false),
            Customers: new ResourcePermissions(Read: true, Create: false, Update: false, Delete: false));

        await UpdateSellerPermissionsAsync(client, adminAuth.AccessToken, seller1, customMatrix);

        // Update only seller1 name, omitting permissions property
        var nameOnlyResp = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/sellers/{seller1.Id}",
            adminAuth.AccessToken,
            new
            {
                name = "Preserve One Renamed",
                email = seller1.Email,
                isActive = true
            });
        nameOnlyResp.StatusCode.Should().Be(HttpStatusCode.OK);
        var afterNameOnly = (await nameOnlyResp.Content.ReadFromJsonAsync<SellerDto>())!;
        afterNameOnly.Name.Should().Be("Preserve One Renamed");
        afterNameOnly.Permissions.ToDomain().Should().Be(customMatrix);

        // Re-run UserSeeder -> must preserve seller1's custom matrix
        using (var scope = factory.Services.CreateScope())
        {
            var seeder = scope.ServiceProvider.GetRequiredService<UserSeeder>();
            await seeder.SeedAsync();
        }

        var s1Get = (await (await SendAuthorizedAsync(client, HttpMethod.Get, $"/api/sellers/{seller1.Id}", adminAuth.AccessToken))
            .Content.ReadFromJsonAsync<SellerDto>())!;
        s1Get.Permissions.ToDomain().Should().Be(customMatrix);

        // seller2 must remain untouched with DefaultSeller
        var s2Get = (await (await SendAuthorizedAsync(client, HttpMethod.Get, $"/api/sellers/{seller2.Id}", adminAuth.AccessToken))
            .Content.ReadFromJsonAsync<SellerDto>())!;
        s2Get.Permissions.ToDomain().Should().Be(UserPermissions.DefaultSeller());
    }

    private static (UserPermissions Allow, UserPermissions Deny) BuildAllowDenyMatrices(string resource, string action)
    {
        var allow = UserPermissions.FullAccess();
        var deny = (resource, action) switch
        {
            ("orders", "read") => new UserPermissions(
                Orders: new ResourcePermissions(false, false, false, false),
                Products: new ResourcePermissions(true, true, true, true),
                Customers: new ResourcePermissions(true, true, true, true)),
            ("orders", "create") => allow with { Orders = allow.Orders with { Create = false } },
            ("orders", "update") => allow with { Orders = allow.Orders with { Update = false } },
            ("orders", "delete") => allow with { Orders = allow.Orders with { Delete = false } },
            ("products", "read") => new UserPermissions(
                Orders: new ResourcePermissions(true, false, false, true),
                Products: new ResourcePermissions(false, false, false, false),
                Customers: new ResourcePermissions(true, true, true, true)),
            ("products", "create") => allow with { Products = allow.Products with { Create = false } },
            ("products", "update") => allow with { Products = allow.Products with { Update = false } },
            ("products", "delete") => allow with { Products = allow.Products with { Delete = false } },
            ("customers", "read") => new UserPermissions(
                Orders: new ResourcePermissions(true, false, false, true),
                Products: new ResourcePermissions(true, true, true, true),
                Customers: new ResourcePermissions(false, false, false, false)),
            ("customers", "create") => allow with { Customers = allow.Customers with { Create = false } },
            ("customers", "update") => allow with { Customers = allow.Customers with { Update = false } },
            ("customers", "delete") => allow with { Customers = allow.Customers with { Delete = false } },
            _ => throw new ArgumentOutOfRangeException(nameof(resource), $"{resource}.{action}")
        };

        return (allow, deny);
    }

    private static Task<HttpResponseMessage> InvokeEndpointForPermissionAsync(
        HttpClient client,
        string sellerToken,
        string resource,
        string action,
        Guid customerId,
        Guid productForOrderId,
        (Guid Id, uint Version) targetOrder,
        (Guid Id, string Sku, uint Version) targetProduct,
        Guid targetCustomerId) => (resource, action) switch
    {
        ("orders", "read") => SendAuthorizedAsync(client, HttpMethod.Get, "/api/orders", sellerToken),
        ("orders", "create") => SendAuthorizedAsync(client, HttpMethod.Post, "/api/orders", sellerToken, new
        {
            clientRequestId = Guid.NewGuid(),
            customerId,
            createdAtDevice = DateTime.UtcNow,
            items = new[] { new { productId = productForOrderId, quantity = 1 } }
        }),
        ("orders", "update") => SendAuthorizedAsync(client, HttpMethod.Put, $"/api/orders/{targetOrder.Id}", sellerToken, new
        {
            customerId,
            version = targetOrder.Version,
            items = new[] { new { productId = productForOrderId, quantity = 3 } }
        }),
        ("orders", "delete") => SendAuthorizedAsync(client, HttpMethod.Delete, $"/api/orders/{targetOrder.Id}?version={targetOrder.Version}", sellerToken),
        ("products", "read") => SendAuthorizedAsync(client, HttpMethod.Get, "/api/products", sellerToken),
        ("products", "create") => SendAuthorizedAsync(client, HttpMethod.Post, "/api/products", sellerToken, new
        {
            sku = NextSku(),
            name = "Created By Seller",
            price = 12.50m,
            stockQty = 10,
            isActive = true
        }),
        ("products", "update") => SendAuthorizedAsync(client, HttpMethod.Put, $"/api/products/{targetProduct.Id}", sellerToken, new
        {
            sku = targetProduct.Sku,
            name = "Updated By Seller",
            price = 19.99m,
            isActive = true,
            version = targetProduct.Version
        }),
        ("products", "delete") => SendAuthorizedAsync(client, HttpMethod.Delete, $"/api/products/{targetProduct.Id}", sellerToken),
        ("customers", "read") => SendAuthorizedAsync(client, HttpMethod.Get, "/api/customers", sellerToken),
        ("customers", "create") => SendAuthorizedAsync(client, HttpMethod.Post, "/api/customers", sellerToken, new
        {
            name = "Created Customer",
            document = GenerateValidCpf(),
            email = UniqueEmail("cust-create"),
            phone = "11999990001",
            city = "São Paulo",
            state = "SP"
        }),
        ("customers", "update") => SendAuthorizedAsync(client, HttpMethod.Put, $"/api/customers/{targetCustomerId}", sellerToken, new
        {
            name = "Updated Customer",
            document = GenerateValidCpf(),
            email = UniqueEmail("cust-update"),
            phone = "11999990002",
            city = "Campinas",
            state = "SP"
        }),
        ("customers", "delete") => SendAuthorizedAsync(client, HttpMethod.Delete, $"/api/customers/{targetCustomerId}", sellerToken),
        _ => throw new ArgumentOutOfRangeException(nameof(resource), $"{resource}.{action}")
    };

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
        var response = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/sellers",
            adminToken,
            new { name, email, password });
        response.StatusCode.Should().Be(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<SellerDto>())!;
    }

    private static async Task UpdateSellerPermissionsAsync(
        HttpClient client,
        string adminToken,
        SellerDto seller,
        UserPermissions permissions)
    {
        var response = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/sellers/{seller.Id}",
            adminToken,
            new
            {
                name = seller.Name,
                email = seller.Email,
                isActive = seller.IsActive,
                permissions = UserPermissionsDto.FromDomain(permissions)
            });
        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    private static async Task<Guid> GetFirstActiveCustomerIdAsync(RotaSyncWebApplicationFactory factory)
    {
        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        return await dbContext.Customers.AsNoTracking().Select(c => c.Id).FirstAsync();
    }

    private static async Task<Guid> CreateCustomerAsync(HttpClient client, string adminToken)
    {
        var resp = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/customers",
            adminToken,
            new
            {
                name = "Cliente Alvo",
                document = GenerateValidCpf(),
                email = UniqueEmail("target-cust"),
                phone = "11988887777",
                city = "São Paulo",
                state = "SP"
            });
        resp.StatusCode.Should().Be(HttpStatusCode.Created);
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync());
        return doc.RootElement.GetProperty("id").GetGuid();
    }

    private static async Task<(Guid Id, string Sku, uint Version)> CreateProductAsync(
        HttpClient client,
        string token,
        string sku,
        string name,
        decimal price,
        int stockQty)
    {
        var resp = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/products",
            token,
            new { sku, name, price, stockQty, isActive = true });
        resp.StatusCode.Should().Be(HttpStatusCode.Created);
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync());
        var root = doc.RootElement;
        return (root.GetProperty("id").GetGuid(), root.GetProperty("sku").GetString()!, root.GetProperty("version").GetUInt32());
    }

    private static async Task<(Guid Id, uint Version)> CreateOrderAsync(
        HttpClient client,
        string token,
        Guid customerId,
        IReadOnlyList<(Guid ProductId, int Quantity)> items)
    {
        var resp = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/orders",
            token,
            new
            {
                clientRequestId = Guid.NewGuid(),
                customerId,
                createdAtDevice = DateTime.UtcNow,
                items = items.Select(i => new { productId = i.ProductId, quantity = i.Quantity }).ToArray()
            });
        resp.StatusCode.Should().Be(HttpStatusCode.Created);
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync());
        var root = doc.RootElement;
        return (root.GetProperty("id").GetGuid(), root.GetProperty("version").GetUInt32());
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

    private static async Task<HttpResponseMessage> SendRawJsonAuthorizedAsync(
        HttpClient client,
        HttpMethod method,
        string url,
        string accessToken,
        string json)
    {
        using var request = new HttpRequestMessage(method, url);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        request.Content = new StringContent(json, Encoding.UTF8, "application/json");
        return await client.SendAsync(request);
    }

    private static string UniqueEmail(string prefix) =>
        $"{prefix}.{Guid.NewGuid():N}@rotasync.test".ToLowerInvariant();

    private static string NextSku()
    {
        var value = Interlocked.Increment(ref _counter);
        return $"PRM-{value:D4}-{Guid.NewGuid():N}"[..20].ToUpperInvariant();
    }

    private static string GenerateValidCpf()
    {
        var seed = Interlocked.Increment(ref _counter) + 100000000;
        var baseDigits = seed.ToString("D9").Select(c => c - '0').ToArray();

        var sum1 = 0;
        for (var i = 0; i < 9; i++)
        {
            sum1 += baseDigits[i] * (10 - i);
        }

        var rem1 = sum1 % 11;
        var d1 = rem1 < 2 ? 0 : 11 - rem1;

        var sum2 = 0;
        for (var i = 0; i < 9; i++)
        {
            sum2 += baseDigits[i] * (11 - i);
        }

        sum2 += d1 * 2;
        var rem2 = sum2 % 11;
        var d2 = rem2 < 2 ? 0 : 11 - rem2;

        return string.Concat(baseDigits.Select(d => d.ToString())) + d1 + d2;
    }
}
