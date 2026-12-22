using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Mvc;
using RotaSync.Api.IntegrationTests.Fixtures;
using RotaSync.Application.Features.Auth.DTOs;

namespace RotaSync.Api.IntegrationTests.Auth;

public sealed class LoginRateLimitTests : IClassFixture<PostgresContainerFixture>
{
    private readonly PostgresContainerFixture _postgres;

    public LoginRateLimitTests(PostgresContainerFixture postgres)
    {
        _postgres = postgres;
    }

    [Fact]
    public async Task Login_ShouldLimitPerIpAfterFiveAttempts_WithoutAffectingOtherIps()
    {
        await using var factory = new RotaSyncWebApplicationFactory(
            _postgres.ConnectionString,
            autoMigrate: true,
            autoSeed: false,
            loginPermitLimit: 5,
            trustPrivateNetworks: true);

        using var client = factory.CreateClient();

        const string limitedIp = "203.0.113.10";
        const string otherIp = "203.0.113.20";

        for (var attempt = 1; attempt <= 5; attempt++)
        {
            var response = await SendLoginFromIpAsync(client, limitedIp);
            response.StatusCode.Should().NotBe(
                HttpStatusCode.TooManyRequests,
                $"attempt {attempt} should be within the 5-request limit");
        }

        var sixthResponse = await SendLoginFromIpAsync(client, limitedIp);
        sixthResponse.StatusCode.Should().Be(HttpStatusCode.TooManyRequests);
        sixthResponse.Content.Headers.ContentType?.MediaType.Should().Be("application/problem+json");

        var problem = await sixthResponse.Content.ReadFromJsonAsync<ProblemDetails>();
        problem.Should().NotBeNull();
        problem!.Status.Should().Be(429);

        var otherIpResponse = await SendLoginFromIpAsync(client, otherIp);
        otherIpResponse.StatusCode.Should().NotBe(
            HttpStatusCode.TooManyRequests,
            "a different client IP should have its own rate limit partition");
    }

    private static async Task<HttpResponseMessage> SendLoginFromIpAsync(HttpClient client, string ipAddress)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/login")
        {
            Content = JsonContent.Create(new LoginRequest("nobody@rotasync.dev", "Wrong@123"))
        };
        request.Headers.Add("X-Forwarded-For", ipAddress);
        return await client.SendAsync(request);
    }
}
