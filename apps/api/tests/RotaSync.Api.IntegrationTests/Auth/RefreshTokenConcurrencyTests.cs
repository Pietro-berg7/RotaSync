using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.Extensions.DependencyInjection;
using RotaSync.Api.IntegrationTests.Fixtures;
using RotaSync.Application.Features.Auth.DTOs;
using RotaSync.Infrastructure.Persistence.Seeders;

namespace RotaSync.Api.IntegrationTests.Auth;

public sealed class RefreshTokenConcurrencyTests : IClassFixture<PostgresContainerFixture>
{
    private readonly PostgresContainerFixture _postgres;

    public RefreshTokenConcurrencyTests(PostgresContainerFixture postgres)
    {
        _postgres = postgres;
    }

    [Fact]
    public async Task Refresh_ConcurrentRequestsWithSameToken_ShouldReturnOneOkOneUnauthorizedAndRevokeFamily()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client1 = factory.CreateClient();
        using var client2 = factory.CreateClient();

        var login = await LoginAsync(client1, "seller@rotasync.dev", "Seller@123", "Concurrent Device");

        var request1 = client1.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest(login.RefreshToken, "Concurrent Device"));
        var request2 = client2.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest(login.RefreshToken, "Concurrent Device"));

        var responses = await Task.WhenAll(request1, request2);

        responses.Count(r => r.StatusCode == HttpStatusCode.OK).Should().Be(1);
        responses.Count(r => r.StatusCode == HttpStatusCode.Unauthorized).Should().Be(1);

        var okResponse = responses.Single(r => r.StatusCode == HttpStatusCode.OK);
        var rotated = (await okResponse.Content.ReadFromJsonAsync<AuthResponse>())!;
        rotated.RefreshToken.Should().NotBe(login.RefreshToken);

        // Losing concurrent reuse must have revoked the entire token family, including the newly issued token
        var subsequentResponse = await client1.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest(rotated.RefreshToken, "Concurrent Device"));
        subsequentResponse.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Refresh_SequentialReuse_ShouldRevokeNewToken()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client1 = factory.CreateClient();
        using var client2 = factory.CreateClient();

        var login = await LoginAsync(client1, "seller@rotasync.dev", "Seller@123", "Sequential Device");

        var rotateResponse = await client1.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest(login.RefreshToken, "Sequential Device"));
        rotateResponse.StatusCode.Should().Be(HttpStatusCode.OK);
        var rotated = (await rotateResponse.Content.ReadFromJsonAsync<AuthResponse>())!;

        var reuseResponse = await client2.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest(login.RefreshToken, "Sequential Device"));
        reuseResponse.StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        var followUpResponse = await client1.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest(rotated.RefreshToken, "Sequential Device"));
        followUpResponse.StatusCode.Should().Be(HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Refresh_RevokingOneFamily_ShouldPreserveIndependentSessionForSameUser()
    {
        await using var factory = CreateFactory();
        await SeedAsync(factory);

        using var client1 = factory.CreateClient();
        using var client2 = factory.CreateClient();

        var family1Login = await LoginAsync(client1, "seller@rotasync.dev", "Seller@123", "Device 1");
        var family2Login = await LoginAsync(client2, "seller@rotasync.dev", "Seller@123", "Device 2");

        // Rotate Family 1 once, then reuse the old token to revoke Family 1
        var rotate1 = await client1.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest(family1Login.RefreshToken, "Device 1"));
        rotate1.StatusCode.Should().Be(HttpStatusCode.OK);

        var reuse1 = await client1.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest(family1Login.RefreshToken, "Device 1"));
        reuse1.StatusCode.Should().Be(HttpStatusCode.Unauthorized);

        // Family 2 must still rotate cleanly
        var rotate2 = await client2.PostAsJsonAsync(
            "/api/auth/refresh",
            new RefreshTokenRequest(family2Login.RefreshToken, "Device 2"));
        rotate2.StatusCode.Should().Be(HttpStatusCode.OK);
        var family2Rotated = (await rotate2.Content.ReadFromJsonAsync<AuthResponse>())!;
        family2Rotated.RefreshToken.Should().NotBe(family2Login.RefreshToken);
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
}
