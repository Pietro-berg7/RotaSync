using System.Net;
using System.Net.Http.Json;
using FluentAssertions;
using Microsoft.AspNetCore.Mvc;
using RotaSync.Api.IntegrationTests.Fixtures;
using Testcontainers.PostgreSql;

namespace RotaSync.Api.IntegrationTests.Foundation;

public class FoundationEndpointsTests : IClassFixture<PostgresContainerFixture>
{
    private readonly PostgresContainerFixture _fixture;

    public FoundationEndpointsTests(PostgresContainerFixture fixture)
    {
        _fixture = fixture;
    }

    [Fact]
    public async Task HealthEndpoint_ShouldReturn200_WhenDatabaseIsAvailable()
    {
        await using var factory = new RotaSyncWebApplicationFactory(_fixture.ConnectionString);
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/health");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }

    [Fact]
    public async Task HealthEndpoint_ShouldReturn503_AfterDatabaseConnectionIsLost()
    {
        await using var disposableDb = new PostgreSqlBuilder("postgres:17-alpine")
            .WithDatabase("rotasync_health_test")
            .WithUsername("rotasync_test")
            .WithPassword("rotasync_test_pwd")
            .Build();

        await disposableDb.StartAsync();

        await using var factory = new RotaSyncWebApplicationFactory(disposableDb.GetConnectionString());
        using var client = factory.CreateClient();

        var healthyResponse = await client.GetAsync("/health");
        healthyResponse.StatusCode.Should().Be(HttpStatusCode.OK);

        await disposableDb.StopAsync();

        var unhealthyResponse = await client.GetAsync("/health");
        unhealthyResponse.StatusCode.Should().Be(HttpStatusCode.ServiceUnavailable);
    }

    [Fact]
    public async Task ConflictException_ShouldReturnProblemDetailsWithStatus409()
    {
        await using var factory = new RotaSyncWebApplicationFactory(_fixture.ConnectionString);
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/_test/throw-conflict");

        response.StatusCode.Should().Be(HttpStatusCode.Conflict);
        response.Content.Headers.ContentType?.MediaType.Should().Be("application/problem+json");

        var problem = await response.Content.ReadFromJsonAsync<ProblemDetails>();
        problem.Should().NotBeNull();
        problem!.Status.Should().Be(409);
        problem.Detail.Should().Be("Simulated conflict for integration test.");
    }

    [Fact]
    public async Task ScalarEndpoint_ShouldReturn200()
    {
        await using var factory = new RotaSyncWebApplicationFactory(_fixture.ConnectionString);
        using var client = factory.CreateClient();

        var response = await client.GetAsync("/scalar/v1");

        response.StatusCode.Should().Be(HttpStatusCode.OK);
    }
}
