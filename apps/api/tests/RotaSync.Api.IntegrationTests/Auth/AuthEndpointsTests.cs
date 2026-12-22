using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using RotaSync.Api.IntegrationTests.Fixtures;
using RotaSync.Application.Features.Auth.DTOs;
using RotaSync.Domain.Users.Enums;
using RotaSync.Infrastructure.Persistence.Context;
using RotaSync.Infrastructure.Persistence.Seeders;

namespace RotaSync.Api.IntegrationTests.Auth;

public sealed class AuthEndpointsTests : IClassFixture<PostgresContainerFixture>
{
    private readonly PostgresContainerFixture _postgres;

    public AuthEndpointsTests(PostgresContainerFixture postgres)
    {
        _postgres = postgres;
    }

    [Fact]
    public async Task SeedIdempotent_AndMe_ShouldReturnCorrectIdentityForAdminAndSeller()
    {
        await using var factory = CreateFactory();
        await SeedTwiceAsync(factory);

        using (var scope = factory.Services.CreateScope())
        {
            var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var users = await dbContext.Users.AsNoTracking().ToListAsync();

            users.Should().HaveCount(2);
            users.Should().ContainSingle(u => u.Email == "admin@rotasync.dev" && u.Role == UserRole.Admin);
            users.Should().ContainSingle(u => u.Email == "seller@rotasync.dev" && u.Role == UserRole.Seller);
        }

        using var client = factory.CreateClient();

        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");
        adminAuth.ExpiresIn.Should().Be(900);
        adminAuth.User.Email.Should().Be("admin@rotasync.dev");
        adminAuth.User.Role.Should().Be("Admin");

        var adminMe = await GetMeAsync(client, adminAuth.AccessToken);
        adminMe.Should().BeEquivalentTo(adminAuth.User);

        var sellerAuth = await LoginAsync(client, "seller@rotasync.dev", "Seller@123");
        sellerAuth.User.Email.Should().Be("seller@rotasync.dev");
        sellerAuth.User.Role.Should().Be("Seller");

        var sellerMe = await GetMeAsync(client, sellerAuth.AccessToken);
        sellerMe.Should().BeEquivalentTo(sellerAuth.User);
    }

    [Fact]
    public async Task Login_WithInvalidCredentialsOrInactiveUser_ShouldReturnSameGenericUnauthorized()
    {
        await using var factory = CreateFactory();
        await SeedTwiceAsync(factory);

        using (var scope = factory.Services.CreateScope())
        {
            var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var seller = await dbContext.Users.SingleAsync(u => u.Email == "seller@rotasync.dev");
            seller.Deactivate();
            await dbContext.SaveChangesAsync();
        }

        try
        {
            using var client = factory.CreateClient();

            var wrongPassword = await client.PostAsJsonAsync(
                "/api/auth/login",
                new LoginRequest("admin@rotasync.dev", "Wrong@123"));
            var unknownEmail = await client.PostAsJsonAsync(
                "/api/auth/login",
                new LoginRequest("nobody@rotasync.dev", "Admin@123"));
            var inactiveUser = await client.PostAsJsonAsync(
                "/api/auth/login",
                new LoginRequest("seller@rotasync.dev", "Seller@123"));

            wrongPassword.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
            unknownEmail.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
            inactiveUser.StatusCode.Should().Be(HttpStatusCode.Unauthorized);

            var wrongProblem = await ReadProblemDetailsAsync(wrongPassword);
            var unknownProblem = await ReadProblemDetailsAsync(unknownEmail);
            var inactiveProblem = await ReadProblemDetailsAsync(inactiveUser);

            unknownProblem.Detail.Should().Be(wrongProblem.Detail);
            inactiveProblem.Detail.Should().Be(wrongProblem.Detail);
        }
        finally
        {
            using var scope = factory.Services.CreateScope();
            var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var seller = await dbContext.Users.SingleAsync(u => u.Email == "seller@rotasync.dev");
            seller.Activate();
            await dbContext.SaveChangesAsync();
        }
    }

    [Fact]
    public async Task Login_WithInvalidPayload_ShouldReturnBadRequestProblemDetails()
    {
        await using var factory = CreateFactory();
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync(
            "/api/auth/login",
            new LoginRequest("not-an-email", ""));

        response.StatusCode.Should().Be(HttpStatusCode.BadRequest);
        response.Content.Headers.ContentType?.MediaType.Should().Be("application/problem+json");

        var content = await response.Content.ReadAsStringAsync();
        using var document = JsonDocument.Parse(content);
        document.RootElement.GetProperty("errors").ValueKind.Should().Be(JsonValueKind.Object);
    }

    [Fact]
    public async Task Refresh_ShouldRotateAtomically_RevokeOnlyCompromisedFamily_AndPreserveOtherSession()
    {
        await using var factory = CreateFactory();
        await SeedTwiceAsync(factory);

        using var client = factory.CreateClient();

        // Session A (FamilyId A) and Session B (FamilyId B) for the same user
        var sessionA1 = await LoginAsync(client, "seller@rotasync.dev", "Seller@123", "Device A");
        var sessionB1 = await LoginAsync(client, "seller@rotasync.dev", "Seller@123", "Device B");

        // Rotate A1 -> A2
        var rotateResponse = await client.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest(sessionA1.RefreshToken, "Device A"));
        rotateResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var sessionA2 = (await rotateResponse.Content.ReadFromJsonAsync<AuthResponse>())!;
        sessionA2.RefreshToken.Should().NotBe(sessionA1.RefreshToken);

        // Reuse A1 -> 401 and revokes entire FamilyId A
        var reuseResponse = await client.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest(sessionA1.RefreshToken, "Device A"));
        reuseResponse.StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        // Successor A2 must now fail because FamilyId A was revoked
        var successorResponse = await client.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest(sessionA2.RefreshToken, "Device A"));
        successorResponse.StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        // Session B (FamilyId B) remains completely unaffected
        var sessionB2Response = await client.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest(sessionB1.RefreshToken, "Device B"));
        sessionB2Response.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task Tokens_WhenExpiredOrUserDeactivated_ShouldReturnUnauthorized()
    {
        var clock = new TestTimeProvider();
        await using var factory = CreateFactory(clock);
        await SeedTwiceAsync(factory);

        using var client = factory.CreateClient();
        var auth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        // Advance +16 minutes -> access token expired
        clock.Advance(TimeSpan.FromMinutes(16));
        using var expiredMeRequest = new HttpRequestMessage(HttpMethod.Get, "/api/auth/me");
        expiredMeRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);
        var expiredMeResponse = await client.SendAsync(expiredMeRequest);
        expiredMeResponse.StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        // Advance +8 days -> refresh token expired
        clock.Advance(TimeSpan.FromDays(8));
        var expiredRefreshResponse = await client.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest(auth.RefreshToken));
        expiredRefreshResponse.StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        // Login again with current clock, then deactivate user and verify refresh fails
        var freshAuth = await LoginAsync(client, "seller@rotasync.dev", "Seller@123");
        using (var scope = factory.Services.CreateScope())
        {
            var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var seller = await dbContext.Users.SingleAsync(u => u.Email == "seller@rotasync.dev");
            seller.Deactivate();
            await dbContext.SaveChangesAsync();
        }

        try
        {
            var deactivatedRefresh = await client.PostAsJsonAsync(
                "/api/auth/refresh",
                new RefreshTokenRequest(freshAuth.RefreshToken));
            deactivatedRefresh.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
        }
        finally
        {
            using var scope = factory.Services.CreateScope();
            var dbContext = scope.ServiceProvider.GetRequiredService<ApplicationDbContext>();
            var seller = await dbContext.Users.SingleAsync(u => u.Email == "seller@rotasync.dev");
            seller.Activate();
            await dbContext.SaveChangesAsync();
        }
    }

    [Fact]
    public async Task Logout_WithExpiredAccessToken_ShouldReturnNoContentAndRevokeRefreshToken()
    {
        var clock = new TestTimeProvider();
        await using var factory = CreateFactory(clock);
        await SeedTwiceAsync(factory);

        using var client = factory.CreateClient();
        var auth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");

        // Expire access token
        clock.Advance(TimeSpan.FromMinutes(16));

        using var logoutRequest = new HttpRequestMessage(HttpMethod.Post, "/api/auth/logout")
        {
            Content = JsonContent.Create(new LogoutRequest(auth.RefreshToken))
        };
        logoutRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", auth.AccessToken);

        var logoutResponse = await client.SendAsync(logoutRequest);
        logoutResponse.StatusCode.Should().Be(HttpStatusCode.NoContent);

        var refreshAfterLogout = await client.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest(auth.RefreshToken));
        refreshAfterLogout.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task AdminOnlyPolicy_ShouldReturnForbiddenForSellerAndOkForAdmin()
    {
        await using var factory = CreateFactory();
        await SeedTwiceAsync(factory);

        using var client = factory.CreateClient();

        var sellerAuth = await LoginAsync(client, "seller@rotasync.dev", "Seller@123");
        using var sellerRequest = new HttpRequestMessage(HttpMethod.Get, "/_test/admin-only");
        sellerRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", sellerAuth.AccessToken);
        var sellerResponse = await client.SendAsync(sellerRequest);
        sellerResponse.StatusCode.Should().Be(HttpStatusCode.Forbidden);

        var adminAuth = await LoginAsync(client, "admin@rotasync.dev", "Admin@123");
        using var adminRequest = new HttpRequestMessage(HttpMethod.Get, "/_test/admin-only");
        adminRequest.Headers.Authorization = new AuthenticationHeaderValue("Bearer", adminAuth.AccessToken);
        var adminResponse = await client.SendAsync(adminRequest);
        adminResponse.StatusCode.Should().Be(HttpStatusCode.OK);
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

    private static async Task<AuthResponse> LoginAsync(
        HttpClient client,
        string email,
        string password,
        string? deviceName = null)
    {
        var response = await client.PostAsJsonAsync(
            "/api/auth/login",
            new LoginRequest(email, password, deviceName));
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        return (await response.Content.ReadFromJsonAsync<AuthResponse>())!;
    }

    private static async Task<UserIdentityDto> GetMeAsync(HttpClient client, string accessToken)
    {
        using var request = new HttpRequestMessage(HttpMethod.Get, "/api/auth/me");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        var response = await client.SendAsync(request);
        response.StatusCode.Should().Be(HttpStatusCode.OK);
        return (await response.Content.ReadFromJsonAsync<UserIdentityDto>())!;
    }

    private static async Task<ProblemDetails> ReadProblemDetailsAsync(HttpResponseMessage response)
    {
        var problem = await response.Content.ReadFromJsonAsync<ProblemDetails>();
        problem.Should().NotBeNull();
        return problem!;
    }
}
