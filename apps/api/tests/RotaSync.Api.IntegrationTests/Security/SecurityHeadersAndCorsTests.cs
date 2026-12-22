using System.Net;
using FluentAssertions;
using RotaSync.Api.IntegrationTests.Fixtures;

namespace RotaSync.Api.IntegrationTests.Security;

public class SecurityHeadersAndCorsTests : IClassFixture<PostgresContainerFixture>
{
    private readonly PostgresContainerFixture _fixture;

    public SecurityHeadersAndCorsTests(PostgresContainerFixture fixture)
    {
        _fixture = fixture;
    }

    [Fact]
    public async Task HealthEndpoint_ShouldIncludeAllSecurityHeaders()
    {
        await using var factory = new RotaSyncWebApplicationFactory(_fixture.ConnectionString);
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/health");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        response.Headers.TryGetValues("X-Content-Type-Options", out var nosniff).Should().BeTrue();
        nosniff.Should().ContainSingle().Which.Should().Be("nosniff");

        response.Headers.TryGetValues("X-Frame-Options", out var frameOptions).Should().BeTrue();
        frameOptions.Should().ContainSingle().Which.Should().Be("DENY");

        response.Headers.TryGetValues("Referrer-Policy", out var referrerPolicy).Should().BeTrue();
        referrerPolicy.Should().ContainSingle().Which.Should().Be("strict-origin-when-cross-origin");

        response.Headers.TryGetValues("Permissions-Policy", out var permissionsPolicy).Should().BeTrue();
        permissionsPolicy.Should().ContainSingle().Which.Should().Be("geolocation=(), microphone=(), camera=()");
    }

    [Fact]
    public async Task PreflightFromAllowedOrigin_ShouldReturnAccessControlAllowOrigin()
    {
        await using var factory = new RotaSyncWebApplicationFactory(_fixture.ConnectionString);
        using var client = factory.CreateClient();

        using var request = new HttpRequestMessage(HttpMethod.Options, "/health");
        request.Headers.Add("Origin", "http://localhost:3000");
        request.Headers.Add("Access-Control-Request-Method", "GET");

        var response = await client.SendAsync(request);

        response.StatusCode.Should().Be(HttpStatusCode.NoContent);
        response.Headers.TryGetValues("Access-Control-Allow-Origin", out var allowOrigin).Should().BeTrue();
        allowOrigin.Should().ContainSingle().Which.Should().Be("http://localhost:3000");
    }

    [Fact]
    public async Task RequestFromAllowedOrigin_ShouldReturnAccessControlAllowOrigin()
    {
        await using var factory = new RotaSyncWebApplicationFactory(_fixture.ConnectionString);
        using var client = factory.CreateClient();

        using var request = new HttpRequestMessage(HttpMethod.Get, "/health");
        request.Headers.Add("Origin", "http://localhost:3000");

        var response = await client.SendAsync(request);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        response.Headers.TryGetValues("Access-Control-Allow-Origin", out var allowOrigin).Should().BeTrue();
        allowOrigin.Should().ContainSingle().Which.Should().Be("http://localhost:3000");
    }

    [Fact]
    public async Task RequestFromDisallowedOrigin_ShouldNotReturnAccessControlAllowOrigin()
    {
        await using var factory = new RotaSyncWebApplicationFactory(_fixture.ConnectionString);
        using var client = factory.CreateClient();

        using var request = new HttpRequestMessage(HttpMethod.Get, "/health");
        request.Headers.Add("Origin", "https://evil.example.com");

        var response = await client.SendAsync(request);

        response.StatusCode.Should().Be(HttpStatusCode.OK);
        response.Headers.Contains("Access-Control-Allow-Origin").Should().BeFalse();
    }
}
