using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RotaSync.Api.IntegrationTests.Fixtures;
using RotaSync.Application.Common.Models;
using RotaSync.Application.Features.Auth.DTOs;
using RotaSync.Application.Features.Sellers.DTOs;
using RotaSync.Infrastructure.Persistence.Context;
using RotaSync.Infrastructure.Persistence.Seeders;

namespace RotaSync.Api.IntegrationTests.Sellers;

public sealed class SellersEndpointsTests : IClassFixture<PostgresContainerFixture>
{
    private readonly PostgresContainerFixture _postgres;

    public SellersEndpointsTests(PostgresContainerFixture postgres)
    {
        _postgres = postgres;
    }

    [Fact]
    public async Task Seller_ShouldReceiveForbidden_OnAllSellersRoutes()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");
        var sellerAuth = await LoginAsync(client, "seller@rotasync.dev", "Seller@123");

        var created = await CreateSellerAsync(
            client,
            adminAuth.AccessToken,
            "Vendedor Bloqueio",
            UniqueEmail("bloqueio"),
            "Senha@123");

        var listResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            "/api/sellers?page=1&pageSize=10",
            sellerAuth.AccessToken);
        listResponse.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        var getResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            $"/api/sellers/{created.Id}",
            sellerAuth.AccessToken);
        getResponse.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        var createResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/sellers",
            sellerAuth.AccessToken,
            new
            {
                name = "Nao Permitido",
                email = UniqueEmail("noperm"),
                password = "Password@123"
            });
        createResponse.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        var updateResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/sellers/{created.Id}",
            sellerAuth.AccessToken,
            new
            {
                name = "Alteracao Bloqueada",
                email = created.Email,
                password = (string?)null,
                isActive = false
            });
        updateResponse.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        var deleteResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Delete,
            $"/api/sellers/{created.Id}",
            sellerAuth.AccessToken);
        deleteResponse.StatusCode.Should().Be(HttpStatusCode.Forbidden);
    }

    [Fact]
    public async Task Admin_ShouldPerformFullCrud_FilterAndPaginate_AndPersistSoftDelete()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var marker = $"Vend{Guid.NewGuid():N}"[..12];
        var email1 = UniqueEmail($"{marker.ToLowerInvariant()}-a");
        var email2 = UniqueEmail($"{marker.ToLowerInvariant()}-b");

        var createResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/sellers",
            adminAuth.AccessToken,
            new
            {
                name = $"{marker} Ana Silva",
                email = email1.ToUpperInvariant(),
                password = "Password@123"
            });

        createResponse.StatusCode.Should().Be(HttpStatusCode.Created);
        createResponse.Headers.Location.Should().NotBeNull();

        var seller1 = (await createResponse.Content.ReadFromJsonAsync<SellerDto>())!;
        seller1.Id.Should().NotBeEmpty();
        seller1.Name.Should().Be($"{marker} Ana Silva");
        seller1.Email.Should().Be(email1);
        seller1.IsActive.Should().BeTrue();

        var seller2 = await CreateSellerAsync(
            client,
            adminAuth.AccessToken,
            $"{marker} Bruno Costa",
            email2,
            "Password@123");

        var getByIdResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            $"/api/sellers/{seller1.Id}",
            adminAuth.AccessToken);
        getByIdResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var fetched = (await getByIdResponse.Content.ReadFromJsonAsync<SellerDto>())!;
        fetched.Id.Should().Be(seller1.Id);
        fetched.Email.Should().Be(email1);

        // Search and pagination
        var listResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            $"/api/sellers?search={marker.ToLowerInvariant()}&page=1&pageSize=1",
            adminAuth.AccessToken);
        listResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var paged = (await listResponse.Content.ReadFromJsonAsync<PagedResult<SellerDto>>())!;
        paged.TotalCount.Should().Be(2);
        paged.Page.Should().Be(1);
        paged.PageSize.Should().Be(1);
        paged.Items.Should().ContainSingle(s => s.Id == seller1.Id);

        // Update name, email, password, and isActive
        var updatedEmail = UniqueEmail($"{marker.ToLowerInvariant()}-updated");
        var updateResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/sellers/{seller1.Id}",
            adminAuth.AccessToken,
            new
            {
                name = $"{marker} Ana Atualizada",
                email = updatedEmail.ToUpperInvariant(),
                password = "NewPassword@456",
                isActive = false
            });
        updateResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var updated = (await updateResponse.Content.ReadFromJsonAsync<SellerDto>())!;
        updated.Name.Should().Be($"{marker} Ana Atualizada");
        updated.Email.Should().Be(updatedEmail);
        updated.IsActive.Should().BeFalse();

        // Filter by onlyActive
        var onlyActiveResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            $"/api/sellers?search={marker}&onlyActive=true&page=1&pageSize=10",
            adminAuth.AccessToken);
        onlyActiveResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var onlyActive = (await onlyActiveResponse.Content.ReadFromJsonAsync<PagedResult<SellerDto>>())!;
        onlyActive.TotalCount.Should().Be(1);
        onlyActive.Items.Should().ContainSingle(s => s.Id == seller2.Id);

        var onlyInactiveResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            $"/api/sellers?search={marker}&onlyActive=false&page=1&pageSize=10",
            adminAuth.AccessToken);
        onlyInactiveResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var onlyInactive = (await onlyInactiveResponse.Content.ReadFromJsonAsync<PagedResult<SellerDto>>())!;
        onlyInactive.TotalCount.Should().Be(1);
        onlyInactive.Items.Should().ContainSingle(s => s.Id == seller1.Id);

        // Re-activate to verify the updated password works
        var reactivateResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/sellers/{seller1.Id}",
            adminAuth.AccessToken,
            new
            {
                name = $"{marker} Ana Atualizada",
                email = updatedEmail,
                password = (string?)null,
                isActive = true
            });
        reactivateResponse.StatusCode.Should().Be(HttpStatusCode.OK);

        var relogin = await LoginAsync(client, updatedEmail, "NewPassword@456");
        relogin.User.Role.Should().Be("Seller");

        // Soft delete
        var deleteResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Delete,
            $"/api/sellers/{seller1.Id}",
            adminAuth.AccessToken);
        deleteResponse.StatusCode.Should().Be(HttpStatusCode.NoContent);

        var getAfterDelete = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            $"/api/sellers/{seller1.Id}",
            adminAuth.AccessToken);
        getAfterDelete.StatusCode.Should().Be(HttpStatusCode.NotFound);

        using var scope = factory.Services.CreateScope();
        var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
        var persisted = await dbContext.Users
            .IgnoreQueryFilters()
            .AsNoTracking()
            .SingleOrDefaultAsync(u => u.Id == seller1.Id);

        persisted.Should().NotBeNull();
        persisted!.IsDeleted.Should().BeTrue();
    }

    [Fact]
    public async Task NewlyCreatedSeller_ShouldLoginWithSellerRole()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var email = UniqueEmail("novo");
        var created = await CreateSellerAsync(client, adminAuth.AccessToken, "Novo Vendedor", email, "Vendedor@123");

        var sellerAuth = await LoginAsync(client, email, "Vendedor@123");
        sellerAuth.User.Id.Should().Be(created.Id);
        sellerAuth.User.Email.Should().Be(email);
        sellerAuth.User.Name.Should().Be("Novo Vendedor");
        sellerAuth.User.Role.Should().Be("Seller");
    }

    [Fact]
    public async Task DuplicateEmail_ShouldReturnConflict_AndAllowRecreateAfterSoftDelete()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        var email = UniqueEmail("duplicado");
        var first = await CreateSellerAsync(client, adminAuth.AccessToken, "Primeiro Vendedor", email, "Password@123");

        var duplicateResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/sellers",
            adminAuth.AccessToken,
            new
            {
                name = "Segundo Vendedor",
                email = email.ToUpperInvariant(),
                password = "Password@123"
            });
        duplicateResponse.StatusCode.Should().Be(HttpStatusCode.Conflict);

        var deleteResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Delete,
            $"/api/sellers/{first.Id}",
            adminAuth.AccessToken);
        deleteResponse.StatusCode.Should().Be(HttpStatusCode.NoContent);

        var recreated = await CreateSellerAsync(client, adminAuth.AccessToken, "Vendedor Recriado", email, "Password@123");
        recreated.Id.Should().NotBe(first.Id);
        recreated.Email.Should().Be(email);
    }

    [Fact]
    public async Task DeactivatingOrDeletingSeller_ShouldRevokeRefreshTokens_AndBlockLoginAndRefresh()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        // Case 1: Deactivate
        var deactivateEmail = UniqueEmail("deact");
        var toDeactivate = await CreateSellerAsync(client, adminAuth.AccessToken, "Para Desativar", deactivateEmail, "Password@123");
        var deactivateSession = await LoginAsync(client, deactivateEmail, "Password@123");

        var deactivateResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/sellers/{toDeactivate.Id}",
            adminAuth.AccessToken,
            new
            {
                name = toDeactivate.Name,
                email = toDeactivate.Email,
                password = (string?)null,
                isActive = false
            });
        deactivateResponse.StatusCode.Should().Be(HttpStatusCode.OK);

        var loginAfterDeactivate = await client.PostAsJsonAsync(
            "/api/auth/login",
            new LoginRequest(deactivateEmail, "Password@123"));
        loginAfterDeactivate.StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        var refreshAfterDeactivate = await client.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest(deactivateSession.RefreshToken));
        refreshAfterDeactivate.StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        using (var scope = factory.Services.CreateScope())
        {
            var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var activeTokens = await dbContext.RefreshTokens
                .AsNoTracking()
                .Where(t => t.UserId == toDeactivate.Id && t.RevokedAt == null)
                .CountAsync();
            activeTokens.Should().Be(0);
        }

        // Case 2: Delete
        var deleteEmail = UniqueEmail("del");
        var toDelete = await CreateSellerAsync(client, adminAuth.AccessToken, "Para Deletar", deleteEmail, "Password@123");
        var deleteSession = await LoginAsync(client, deleteEmail, "Password@123");

        var deleteResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Delete,
            $"/api/sellers/{toDelete.Id}",
            adminAuth.AccessToken);
        deleteResponse.StatusCode.Should().Be(HttpStatusCode.NoContent);

        var loginAfterDelete = await client.PostAsJsonAsync(
            "/api/auth/login",
            new LoginRequest(deleteEmail, "Password@123"));
        loginAfterDelete.StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        var refreshAfterDelete = await client.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest(deleteSession.RefreshToken));
        refreshAfterDelete.StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        using (var scope = factory.Services.CreateScope())
        {
            var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var activeTokens = await dbContext.RefreshTokens
                .AsNoTracking()
                .Where(t => t.UserId == toDelete.Id && t.RevokedAt == null)
                .CountAsync();
            activeTokens.Should().Be(0);
        }
    }

    [Fact]
    public async Task OperationsTargetingAdminId_ShouldReturnNotFound()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client = factory.CreateClient();
        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");
        var adminId = adminAuth.User.Id;

        var getResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Get,
            $"/api/sellers/{adminId}",
            adminAuth.AccessToken);
        getResponse.StatusCode.Should().Be(HttpStatusCode.NotFound);

        var updateResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Put,
            $"/api/sellers/{adminId}",
            adminAuth.AccessToken,
            new
            {
                name = "Tentativa Alterar Admin",
                email = "admin@rotasync.dev",
                password = (string?)null,
                isActive = false
            });
        updateResponse.StatusCode.Should().Be(HttpStatusCode.NotFound);

        var deleteResponse = await SendAuthorizedAsync(
            client,
            HttpMethod.Delete,
            $"/api/sellers/{adminId}",
            adminAuth.AccessToken);
        deleteResponse.StatusCode.Should().Be(HttpStatusCode.NotFound);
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
        string token,
        string name,
        string email,
        string password)
    {
        var response = await SendAuthorizedAsync(
            client,
            HttpMethod.Post,
            "/api/sellers",
            token,
            new { name, email, password });

        response.StatusCode.Should().Be(HttpStatusCode.Created);
        return (await response.Content.ReadFromJsonAsync<SellerDto>())!;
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
}
