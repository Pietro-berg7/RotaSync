using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RotaSync.Api.IntegrationTests.Fixtures;
using RotaSync.Application.Common.Abstractions.Authentication;
using RotaSync.Application.Features.Auth.DTOs;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Orders.Enums;
using RotaSync.Domain.Users.Entities;
using RotaSync.Domain.Users.Enums;
using RotaSync.Infrastructure.Persistence.Context;
using RotaSync.Infrastructure.Persistence.Seeders;

namespace RotaSync.Api.IntegrationTests.Orders;

public sealed class OrdersEndpointsTests : IClassFixture<PostgresContainerFixture>
{
    private static int _skuCounter;

    private readonly PostgresContainerFixture _postgres;

    public OrdersEndpointsTests(PostgresContainerFixture postgres)
    {
        _postgres = postgres;
    }

    [Fact]
    public async Task CA01_CreateOrder_ShouldReturnPending201_UseServerPrices_AssignSequentialNumber_AndLeaveStockUnchanged()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");
        var sellerToken = await LoginAsync(client, "seller@rotasync.dev", "Seller@123");

        var customerId = await GetFirstActiveCustomerIdAsync(factory);
        var product1 = await CreateProductAsync(client, adminToken, NextSku(), "Produto Preço 1", 100.50m, 20, true);
        var product2 = await CreateProductAsync(client, adminToken, NextSku(), "Produto Preço 2", 25.00m, 15, true);

        var firstResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/orders",
            sellerToken,
            new
            {
                clientRequestId = Guid.NewGuid(),
                customerId,
                createdAtDevice = DateTime.UtcNow,
                notes = "Pedido com preço adulterado no cliente",
                items = new object[]
                {
                    new { productId = product1.Id, quantity = 2, unitPrice = 0.01m, total = 0.02m },
                    new { productId = product2.Id, quantity = 3, unitPrice = 1.00m, total = 3.00m }
                }
            });

        firstResponse.StatusCode.Should().Be(HttpStatusCode.Created);
        firstResponse.Headers.Location.Should().NotBeNull();

        using var firstDoc = JsonDocument.Parse(await firstResponse.Content.ReadAsStringAsync());
        var firstRoot = firstDoc.RootElement;
        var firstNumber = firstRoot.GetProperty("number").GetInt32();
        firstNumber.Should().BeGreaterThanOrEqualTo(1001);
        ReadStatus(firstRoot.GetProperty("status")).Should().Be(OrderStatus.Pending);
        firstRoot.GetProperty("total").GetDecimal().Should().Be(276.00m);

        var items = firstRoot.GetProperty("items").EnumerateArray().ToList();
        items.Should().HaveCount(2);

        var item1 = items.Single(i => i.GetProperty("productId").GetGuid() == product1.Id);
        item1.GetProperty("unitPrice").GetDecimal().Should().Be(100.50m);
        item1.GetProperty("total").GetDecimal().Should().Be(201.00m);

        var item2 = items.Single(i => i.GetProperty("productId").GetGuid() == product2.Id);
        item2.GetProperty("unitPrice").GetDecimal().Should().Be(25.00m);
        item2.GetProperty("total").GetDecimal().Should().Be(75.00m);

        var secondResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/orders",
            sellerToken,
            new
            {
                clientRequestId = Guid.NewGuid(),
                customerId,
                createdAtDevice = DateTime.UtcNow,
                items = new object[]
                {
                    new { productId = product1.Id, quantity = 1 }
                }
            });

        secondResponse.StatusCode.Should().Be(HttpStatusCode.Created);
        using var secondDoc = JsonDocument.Parse(await secondResponse.Content.ReadAsStringAsync());
        secondDoc.RootElement.GetProperty("number").GetInt32().Should().BeGreaterThan(firstNumber);

        (await GetProductStockAsync(factory, product1.Id)).Should().Be(20);
        (await GetProductStockAsync(factory, product2.Id)).Should().Be(15);
    }

    [Fact]
    public async Task CA02_CreateOrder_WithInvalidInputs_ShouldReturnBadRequest()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");
        var sellerToken = await LoginAsync(client, "seller@rotasync.dev", "Seller@123");

        var customerId = await GetFirstActiveCustomerIdAsync(factory);
        var activeProduct = await CreateProductAsync(client, adminToken, NextSku(), "Ativo", 10m, 10, true);
        var inactiveProduct = await CreateProductAsync(client, adminToken, NextSku(), "Inativo", 10m, 10, false);
        var deletedProduct = await CreateProductAsync(client, adminToken, NextSku(), "Excluído", 10m, 10, true);
        var deleteProdResponse = await SendAuthorizedAsync(client, HttpMethod.Delete, $"/api/products/{deletedProduct.Id}", adminToken);
        deleteProdResponse.StatusCode.Should().Be(HttpStatusCode.NoContent);

        var deletedCustomerId = await CreateAndDeleteCustomerAsync(client, adminToken);

        var invalidPayloads = new object[]
        {
            // Cliente excluído
            new
            {
                clientRequestId = Guid.NewGuid(),
                customerId = deletedCustomerId,
                createdAtDevice = DateTime.UtcNow,
                items = new[] { new { productId = activeProduct.Id, quantity = 1 } }
            },
            // Produto excluído
            new
            {
                clientRequestId = Guid.NewGuid(),
                customerId,
                createdAtDevice = DateTime.UtcNow,
                items = new[] { new { productId = deletedProduct.Id, quantity = 1 } }
            },
            // Produto inativo
            new
            {
                clientRequestId = Guid.NewGuid(),
                customerId,
                createdAtDevice = DateTime.UtcNow,
                items = new[] { new { productId = inactiveProduct.Id, quantity = 1 } }
            },
            // Lista vazia
            new
            {
                clientRequestId = Guid.NewGuid(),
                customerId,
                createdAtDevice = DateTime.UtcNow,
                items = Array.Empty<object>()
            },
            // Produto repetido
            new
            {
                clientRequestId = Guid.NewGuid(),
                customerId,
                createdAtDevice = DateTime.UtcNow,
                items = new[]
                {
                    new { productId = activeProduct.Id, quantity = 1 },
                    new { productId = activeProduct.Id, quantity = 2 }
                }
            },
            // Quantidade 0
            new
            {
                clientRequestId = Guid.NewGuid(),
                customerId,
                createdAtDevice = DateTime.UtcNow,
                items = new[] { new { productId = activeProduct.Id, quantity = 0 } }
            },
            // Quantidade 10000
            new
            {
                clientRequestId = Guid.NewGuid(),
                customerId,
                createdAtDevice = DateTime.UtcNow,
                items = new[] { new { productId = activeProduct.Id, quantity = 10000 } }
            },
            // Observações > 500 caracteres
            new
            {
                clientRequestId = Guid.NewGuid(),
                customerId,
                createdAtDevice = DateTime.UtcNow,
                notes = new string('N', 501),
                items = new[] { new { productId = activeProduct.Id, quantity = 1 } }
            }
        };

        foreach (var payload in invalidPayloads)
        {
            var response = await SendAuthorizedAsync(client, HttpMethod.Post, "/api/orders", sellerToken, payload);
            response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        }
    }

    [Fact]
    public async Task CA03_CreateOrder_ShouldBeIdempotentSerialAndParallel_AndIsolatedAcrossSellers()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");
        var seller1Token = await LoginAsync(client, "seller@rotasync.dev", "Seller@123");

        var seller2Email = $"seller2-{Guid.NewGuid():N}@rotasync.dev";
        await CreateSellerAsync(factory, "Segundo Vendedor", seller2Email, "Seller@123");
        var seller2Token = await LoginAsync(client, seller2Email, "Seller@123");

        var customerId = await GetFirstActiveCustomerIdAsync(factory);
        var product = await CreateProductAsync(client, adminToken, NextSku(), "Produto Idempotente", 50m, 50, true);

        // Repetição serial
        var serialKey = Guid.NewGuid();
        var serialPayload = new
        {
            clientRequestId = serialKey,
            customerId,
            createdAtDevice = DateTime.UtcNow,
            items = new[] { new { productId = product.Id, quantity = 2 } }
        };

        var serialFirst = await SendAuthorizedAsync(client, HttpMethod.Post, "/api/orders", seller1Token, serialPayload);
        var serialSecond = await SendAuthorizedAsync(client, HttpMethod.Post, "/api/orders", seller1Token, serialPayload);

        serialFirst.StatusCode.Should().Be(HttpStatusCode.Created);
        serialSecond.StatusCode.Should().Be(HttpStatusCode.OK);

        using var s1Doc = JsonDocument.Parse(await serialFirst.Content.ReadAsStringAsync());
        using var s2Doc = JsonDocument.Parse(await serialSecond.Content.ReadAsStringAsync());
        s2Doc.RootElement.GetProperty("id").GetGuid().Should().Be(s1Doc.RootElement.GetProperty("id").GetGuid());
        s2Doc.RootElement.GetProperty("number").GetInt32().Should().Be(s1Doc.RootElement.GetProperty("number").GetInt32());

        // Outro vendedor usando o MESMO clientRequestId cria pedido isolado
        var crossSellerResponse = await SendAuthorizedAsync(client, HttpMethod.Post, "/api/orders", seller2Token, serialPayload);
        crossSellerResponse.StatusCode.Should().Be(HttpStatusCode.Created);
        using var crossDoc = JsonDocument.Parse(await crossSellerResponse.Content.ReadAsStringAsync());
        crossDoc.RootElement.GetProperty("id").GetGuid().Should().NotBe(s1Doc.RootElement.GetProperty("id").GetGuid());

        // Repetição paralela (Task.WhenAll) pelo mesmo vendedor
        var parallelKey = Guid.NewGuid();
        var parallelPayload = new
        {
            clientRequestId = parallelKey,
            customerId,
            createdAtDevice = DateTime.UtcNow,
            items = new[] { new { productId = product.Id, quantity = 1 } }
        };

        var task1 = SendAuthorizedAsync(client, HttpMethod.Post, "/api/orders", seller1Token, parallelPayload);
        var task2 = SendAuthorizedAsync(client, HttpMethod.Post, "/api/orders", seller1Token, parallelPayload);
        var parallelResponses = await Task.WhenAll(task1, task2);

        parallelResponses.Select(r => r.StatusCode)
            .Should().BeEquivalentTo([HttpStatusCode.Created, HttpStatusCode.OK]);

        using var p1Doc = JsonDocument.Parse(await parallelResponses[0].Content.ReadAsStringAsync());
        using var p2Doc = JsonDocument.Parse(await parallelResponses[1].Content.ReadAsStringAsync());
        p1Doc.RootElement.GetProperty("id").GetGuid().Should().Be(p2Doc.RootElement.GetProperty("id").GetGuid());
        p1Doc.RootElement.GetProperty("number").GetInt32().Should().Be(p2Doc.RootElement.GetProperty("number").GetInt32());

        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var serialCount = await dbContext.Orders.AsNoTracking()
            .CountAsync(o => o.ClientRequestId == serialKey);
        var parallelCount = await dbContext.Orders.AsNoTracking()
            .CountAsync(o => o.ClientRequestId == parallelKey);

        serialCount.Should().Be(2);
        parallelCount.Should().Be(1);
    }

    [Fact]
    public async Task CA04_AllFiveValidTransitions_ShouldUpdateStatusAndStockExactly()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");
        var sellerToken = await LoginAsync(client, "seller@rotasync.dev", "Seller@123");

        var customerId = await GetFirstActiveCustomerIdAsync(factory);
        var product = await CreateProductAsync(client, adminToken, NextSku(), "Produto Transições", 20m, 100, true);

        // 1) Pending -> Cancel (sem impacto no estoque)
        var order1 = await CreateOrderAsync(client, sellerToken, customerId, [(product.Id, 5)]);
        (await GetProductStockAsync(factory, product.Id)).Should().Be(100);

        var cancelPendingResp = await SendAuthorizedAsync(
            client, HttpMethod.Post, $"/api/orders/{order1.Id}/cancel", adminToken, new { version = order1.Version });
        cancelPendingResp.StatusCode.Should().Be(HttpStatusCode.OK);
        using (var doc = JsonDocument.Parse(await cancelPendingResp.Content.ReadAsStringAsync()))
        {
            ReadStatus(doc.RootElement.GetProperty("status")).Should().Be(OrderStatus.Canceled);
        }
        (await GetProductStockAsync(factory, product.Id)).Should().Be(100);

        // 2) Pending -> Approve (baixa estoque) -> Cancel (devolve estoque)
        var order2 = await CreateOrderAsync(client, sellerToken, customerId, [(product.Id, 10)]);
        var approveOrder2Resp = await SendAuthorizedAsync(
            client, HttpMethod.Post, $"/api/orders/{order2.Id}/approve", adminToken, new { version = order2.Version });
        approveOrder2Resp.StatusCode.Should().Be(HttpStatusCode.OK);
        uint approvedOrder2Version;
        using (var doc = JsonDocument.Parse(await approveOrder2Resp.Content.ReadAsStringAsync()))
        {
            ReadStatus(doc.RootElement.GetProperty("status")).Should().Be(OrderStatus.Approved);
            approvedOrder2Version = doc.RootElement.GetProperty("version").GetUInt32();
        }
        (await GetProductStockAsync(factory, product.Id)).Should().Be(90);

        var cancelApprovedResp = await SendAuthorizedAsync(
            client, HttpMethod.Post, $"/api/orders/{order2.Id}/cancel", adminToken, new { version = approvedOrder2Version });
        cancelApprovedResp.StatusCode.Should().Be(HttpStatusCode.OK);
        using (var doc = JsonDocument.Parse(await cancelApprovedResp.Content.ReadAsStringAsync()))
        {
            ReadStatus(doc.RootElement.GetProperty("status")).Should().Be(OrderStatus.Canceled);
        }
        (await GetProductStockAsync(factory, product.Id)).Should().Be(100);

        // 3) Pending -> Approve (baixa estoque) -> Invoice (mantém baixa) -> Cancel (devolve estoque)
        var order3 = await CreateOrderAsync(client, sellerToken, customerId, [(product.Id, 15)]);
        var approveOrder3Resp = await SendAuthorizedAsync(
            client, HttpMethod.Post, $"/api/orders/{order3.Id}/approve", adminToken, new { version = order3.Version });
        approveOrder3Resp.StatusCode.Should().Be(HttpStatusCode.OK);
        uint approvedOrder3Version;
        using (var doc = JsonDocument.Parse(await approveOrder3Resp.Content.ReadAsStringAsync()))
        {
            ReadStatus(doc.RootElement.GetProperty("status")).Should().Be(OrderStatus.Approved);
            approvedOrder3Version = doc.RootElement.GetProperty("version").GetUInt32();
        }
        (await GetProductStockAsync(factory, product.Id)).Should().Be(85);

        var invoiceResp = await SendAuthorizedAsync(
            client, HttpMethod.Post, $"/api/orders/{order3.Id}/invoice", adminToken, new { version = approvedOrder3Version });
        invoiceResp.StatusCode.Should().Be(HttpStatusCode.OK);
        uint invoicedOrder3Version;
        using (var doc = JsonDocument.Parse(await invoiceResp.Content.ReadAsStringAsync()))
        {
            ReadStatus(doc.RootElement.GetProperty("status")).Should().Be(OrderStatus.Invoiced);
            invoicedOrder3Version = doc.RootElement.GetProperty("version").GetUInt32();
        }
        (await GetProductStockAsync(factory, product.Id)).Should().Be(85);

        var cancelInvoicedResp = await SendAuthorizedAsync(
            client, HttpMethod.Post, $"/api/orders/{order3.Id}/cancel", adminToken, new { version = invoicedOrder3Version });
        cancelInvoicedResp.StatusCode.Should().Be(HttpStatusCode.OK);
        using (var doc = JsonDocument.Parse(await cancelInvoicedResp.Content.ReadAsStringAsync()))
        {
            ReadStatus(doc.RootElement.GetProperty("status")).Should().Be(OrderStatus.Canceled);
        }
        (await GetProductStockAsync(factory, product.Id)).Should().Be(100);
    }

    [Fact]
    public async Task CA05_CA07_InvalidTransitionAndInsufficientStock_ShouldReturn409WithCodes_Rollback_AndNotWriteAuditLog()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");
        var sellerToken = await LoginAsync(client, "seller@rotasync.dev", "Seller@123");

        var customerId = await GetFirstActiveCustomerIdAsync(factory);
        var product1 = await CreateProductAsync(client, adminToken, NextSku(), "Item OK", 10m, 10, true);
        var product2 = await CreateProductAsync(client, adminToken, NextSku(), "Item Sem Saldo", 20m, 2, true);

        // Falta de estoque no 2º item -> rollback total e sem AuditLog
        var insufficientOrder = await CreateOrderAsync(client, sellerToken, customerId, [(product1.Id, 3), (product2.Id, 5)]);
        var insufficientResp = await SendAuthorizedAsync(
            client, HttpMethod.Post, $"/api/orders/{insufficientOrder.Id}/approve", adminToken, new { version = insufficientOrder.Version });

        insufficientResp.StatusCode.Should().Be(HttpStatusCode.Conflict);
        using (var doc = JsonDocument.Parse(await insufficientResp.Content.ReadAsStringAsync()))
        {
            doc.RootElement.GetProperty("code").GetString().Should().Be(ConflictCodes.InsufficientStock);
        }

        (await GetProductStockAsync(factory, product1.Id)).Should().Be(10);
        (await GetProductStockAsync(factory, product2.Id)).Should().Be(2);

        using (var scope = factory.Services.CreateScope())
        {
            var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var persistedOrder = await dbContext.Orders.AsNoTracking().SingleAsync(o => o.Id == insufficientOrder.Id);
            persistedOrder.Status.Should().Be(OrderStatus.Pending);

            var auditCount = await dbContext.AuditLogs.AsNoTracking()
                .CountAsync(a => a.Entity == "Order" && a.EntityId == insufficientOrder.Id);
            auditCount.Should().Be(0);
        }

        // Cancelar e tentar aprovar (transição inválida -> 409 INVALID_ORDER_TRANSITION)
        var cancelResp = await SendAuthorizedAsync(
            client, HttpMethod.Post, $"/api/orders/{insufficientOrder.Id}/cancel", adminToken, new { version = insufficientOrder.Version });
        cancelResp.StatusCode.Should().Be(HttpStatusCode.OK);
        uint canceledVersion;
        using (var doc = JsonDocument.Parse(await cancelResp.Content.ReadAsStringAsync()))
        {
            canceledVersion = doc.RootElement.GetProperty("version").GetUInt32();
        }

        var invalidTransitionResp = await SendAuthorizedAsync(
            client, HttpMethod.Post, $"/api/orders/{insufficientOrder.Id}/approve", adminToken, new { version = canceledVersion });

        invalidTransitionResp.StatusCode.Should().Be(HttpStatusCode.Conflict);
        using (var doc = JsonDocument.Parse(await invalidTransitionResp.Content.ReadAsStringAsync()))
        {
            doc.RootElement.GetProperty("code").GetString().Should().Be(ConflictCodes.InvalidOrderTransition);
        }

        using (var scope = factory.Services.CreateScope())
        {
            var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var logs = await dbContext.AuditLogs.AsNoTracking()
                .Where(a => a.Entity == "Order" && a.EntityId == insufficientOrder.Id)
                .ToListAsync();

            logs.Should().HaveCount(1);
            logs[0].Action.Should().Be("Cancel");
            logs[0].UserId.Should().NotBeEmpty();
            logs[0].Before.Should().NotBeNullOrWhiteSpace();
            logs[0].After.Should().NotBeNullOrWhiteSpace();
        }
    }

    [Fact]
    public async Task CA06_CA07_StaleVersionOnOrderAndProduct_ShouldReturn409VersionConflict_AndAuditSuccessfulChanges()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");
        var sellerToken = await LoginAsync(client, "seller@rotasync.dev", "Seller@123");

        var customerId = await GetFirstActiveCustomerIdAsync(factory);
        var product = await CreateProductAsync(client, adminToken, NextSku(), "Produto Concorrência", 30m, 20, true);

        // Concorrência em Product PUT
        var putOk = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/products/{product.Id}",
            adminToken,
            new { sku = product.Sku, name = "Nome Novo", price = 35m, isActive = true, version = product.Version });
        putOk.StatusCode.Should().Be(HttpStatusCode.OK);
        uint updatedProductVersion;
        using (var doc = JsonDocument.Parse(await putOk.Content.ReadAsStringAsync()))
        {
            updatedProductVersion = doc.RootElement.GetProperty("version").GetUInt32();
        }

        var putStale = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/products/{product.Id}",
            adminToken,
            new { sku = product.Sku, name = "Nome Velho", price = 31m, isActive = true, version = product.Version });
        putStale.StatusCode.Should().Be(HttpStatusCode.Conflict);
        using (var doc = JsonDocument.Parse(await putStale.Content.ReadAsStringAsync()))
        {
            doc.RootElement.GetProperty("code").GetString().Should().Be(ConflictCodes.VersionConflict);
        }

        // Concorrência em Product stock-adjustments + AuditLog
        var adjustOk = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            $"/api/products/{product.Id}/stock-adjustments",
            adminToken,
            new { delta = 5, reason = "Entrada inventário", version = updatedProductVersion });
        adjustOk.StatusCode.Should().Be(HttpStatusCode.OK);

        var adjustStale = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            $"/api/products/{product.Id}/stock-adjustments",
            adminToken,
            new { delta = -2, reason = "Baixa desatualizada", version = updatedProductVersion });
        adjustStale.StatusCode.Should().Be(HttpStatusCode.Conflict);
        using (var doc = JsonDocument.Parse(await adjustStale.Content.ReadAsStringAsync()))
        {
            doc.RootElement.GetProperty("code").GetString().Should().Be(ConflictCodes.VersionConflict);
        }

        // Concorrência em Order transition
        var order = await CreateOrderAsync(client, sellerToken, customerId, [(product.Id, 2)]);
        var approveOk = await SendAuthorizedAsync(
            client, HttpMethod.Post, $"/api/orders/{order.Id}/approve", adminToken, new { version = order.Version });
        approveOk.StatusCode.Should().Be(HttpStatusCode.OK);

        var invoiceStale = await SendAuthorizedAsync(
            client, HttpMethod.Post, $"/api/orders/{order.Id}/invoice", adminToken, new { version = order.Version });
        invoiceStale.StatusCode.Should().Be(HttpStatusCode.Conflict);
        using (var doc = JsonDocument.Parse(await invoiceStale.Content.ReadAsStringAsync()))
        {
            doc.RootElement.GetProperty("code").GetString().Should().Be(ConflictCodes.VersionConflict);
        }

        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var productLogs = await dbContext.AuditLogs.AsNoTracking()
            .Where(a => a.Entity == "Product" && a.EntityId == product.Id)
            .ToListAsync();
        productLogs.Should().HaveCount(1);
        productLogs[0].Action.Should().Be("StockAdjustment");
        productLogs[0].After.Should().Contain("Entrada inventário");

        var orderLogs = await dbContext.AuditLogs.AsNoTracking()
            .Where(a => a.Entity == "Order" && a.EntityId == order.Id)
            .ToListAsync();
        orderLogs.Should().HaveCount(1);
        orderLogs[0].Action.Should().Be("Approve");
    }

    [Fact]
    public async Task CA08_Seller_ShouldBeIsolatedInList_AndReceive403OnOtherSellerDetailAndTransitions()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminToken = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");
        var seller1Token = await LoginAsync(client, "seller@rotasync.dev", "Seller@123");

        var seller2Email = $"seller-iso-{Guid.NewGuid():N}@rotasync.dev";
        var seller2Id = await CreateSellerAsync(factory, "Vendedor Isolado", seller2Email, "Seller@123");
        var seller2Token = await LoginAsync(client, seller2Email, "Seller@123");

        var customerId = await GetFirstActiveCustomerIdAsync(factory);
        var product = await CreateProductAsync(client, adminToken, NextSku(), "Produto Isolamento", 40m, 30, true);

        var seller1Order = await CreateOrderAsync(client, seller1Token, customerId, [(product.Id, 1)]);
        var seller2Order = await CreateOrderAsync(client, seller2Token, customerId, [(product.Id, 2)]);

        // Seller1 passando sellerId do Seller2 continua vendo apenas os próprios pedidos
        var listResp = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            $"/api/orders?sellerId={seller2Id}&page=1&pageSize=100",
            seller1Token);
        listResp.StatusCode.Should().Be(HttpStatusCode.OK);
        using (var doc = JsonDocument.Parse(await listResp.Content.ReadAsStringAsync()))
        {
            var ids = doc.RootElement.GetProperty("items").EnumerateArray()
                .Select(i => i.GetProperty("id").GetGuid())
                .ToList();
            ids.Should().Contain(seller1Order.Id);
            ids.Should().NotContain(seller2Order.Id);
        }

        // Seller1 acessando detalhe do pedido do Seller2 recebe 403
        var detailResp = await SendAuthorizedAsync(client, HttpMethod.Get, $"/api/orders/{seller2Order.Id}", seller1Token);
        detailResp.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        // Seller1 tentando executar transições recebe 403
        var approveResp = await SendAuthorizedAsync(
            client, HttpMethod.Post, $"/api/orders/{seller1Order.Id}/approve", seller1Token, new { version = seller1Order.Version });
        approveResp.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        var invoiceResp = await SendAuthorizedAsync(
            client, HttpMethod.Post, $"/api/orders/{seller1Order.Id}/invoice", seller1Token, new { version = seller1Order.Version });
        invoiceResp.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        var cancelResp = await SendAuthorizedAsync(
            client, HttpMethod.Post, $"/api/orders/{seller1Order.Id}/cancel", seller1Token, new { version = seller1Order.Version });
        cancelResp.StatusCode.Should().Be(HttpStatusCode.Forbidden);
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

    private static async Task<Guid> CreateSellerAsync(
        RotaSyncWebApplicationFactory factory,
        string name,
        string email,
        string password)
    {
        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var passwordHasher = scope.ServiceProvider.GetRequiredService<IPasswordHasher>();

        var user = User.Create(name, email, passwordHasher.Hash(password), UserRole.Seller);
        await dbContext.Users.AddAsync(user);
        await dbContext.SaveChangesAsync();
        return user.Id;
    }

    private static async Task<Guid> GetFirstActiveCustomerIdAsync(RotaSyncWebApplicationFactory factory)
    {
        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        return await dbContext.Customers.AsNoTracking()
            .Select(c => c.Id)
            .FirstAsync();
    }

    private static async Task<Guid> CreateAndDeleteCustomerAsync(HttpClient client, string adminToken)
    {
        var createResp = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/customers",
            adminToken,
            new
            {
                name = "Cliente Removido",
                document = "52998224725",
                email = $"deleted-{Guid.NewGuid():N}@rotasync.dev",
                phone = "11999990000",
                city = "São Paulo",
                state = "SP"
            });
        createResp.StatusCode.Should().Be(HttpStatusCode.Created);

        using var doc = JsonDocument.Parse(await createResp.Content.ReadAsStringAsync());
        var customerId = doc.RootElement.GetProperty("id").GetGuid();

        var deleteResp = await SendAuthorizedAsync(client, HttpMethod.Delete, $"/api/customers/{customerId}", adminToken);
        deleteResp.StatusCode.Should().Be(HttpStatusCode.NoContent);

        return customerId;
    }

    private static async Task<(Guid Id, string Sku, uint Version)> CreateProductAsync(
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
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var root = doc.RootElement;
        return (
            root.GetProperty("id").GetGuid(),
            root.GetProperty("sku").GetString()!,
            root.GetProperty("version").GetUInt32());
    }

    private static async Task<(Guid Id, uint Version)> CreateOrderAsync(
        HttpClient client,
        string token,
        Guid customerId,
        IReadOnlyList<(Guid ProductId, int Quantity)> items)
    {
        var response = await SendAuthorizedAsync(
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

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        using var doc = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
        var root = doc.RootElement;
        return (root.GetProperty("id").GetGuid(), root.GetProperty("version").GetUInt32());
    }

    private static async Task<int> GetProductStockAsync(RotaSyncWebApplicationFactory factory, Guid productId)
    {
        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        return await dbContext.Products.AsNoTracking()
            .Where(p => p.Id == productId)
            .Select(p => p.StockQty)
            .SingleAsync();
    }

    private static OrderStatus ReadStatus(JsonElement element) =>
        element.ValueKind == JsonValueKind.Number
            ? (OrderStatus)element.GetInt32()
            : Enum.Parse<OrderStatus>(element.GetString()!, ignoreCase: true);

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
        return $"ORD-{value:D4}-{Guid.NewGuid():N}"[..20].ToUpperInvariant();
    }
}
