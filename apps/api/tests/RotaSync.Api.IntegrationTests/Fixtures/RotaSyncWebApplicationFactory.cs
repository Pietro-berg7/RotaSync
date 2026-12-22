using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using RotaSync.Api.Authorization;
using RotaSync.Domain.Common.Exceptions;

namespace RotaSync.Api.IntegrationTests.Fixtures;

public sealed class RotaSyncWebApplicationFactory : WebApplicationFactory<Program>
{
    private const string TestJwtSecret = "test-jwt-secret-key-with-at-least-32-characters!";

    private readonly string _connectionString;
    private readonly bool _autoMigrate;
    private readonly bool _autoSeed;
    private readonly TimeProvider? _timeProvider;
    private readonly int _loginPermitLimit;
    private readonly bool _trustPrivateNetworks;

    public RotaSyncWebApplicationFactory(
        string connectionString,
        bool autoMigrate = true,
        bool autoSeed = false,
        TimeProvider? timeProvider = null,
        int loginPermitLimit = 1000,
        bool trustPrivateNetworks = false)
    {
        _connectionString = connectionString;
        _autoMigrate = autoMigrate;
        _autoSeed = autoSeed;
        _timeProvider = timeProvider;
        _loginPermitLimit = loginPermitLimit;
        _trustPrivateNetworks = trustPrivateNetworks;
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("ConnectionStrings:DefaultConnection", _connectionString);
        builder.UseSetting("Database:AutoMigrate", _autoMigrate.ToString());
        builder.UseSetting("Database:AutoSeed", _autoSeed.ToString());
        builder.UseSetting("Jwt:Secret", TestJwtSecret);
        builder.UseSetting("RateLimiting:LoginPermitLimit", _loginPermitLimit.ToString());
        builder.UseSetting("ForwardedHeaders:TrustPrivateNetworks", _trustPrivateNetworks.ToString());

        builder.ConfigureServices(services =>
        {
            if (_timeProvider is not null)
            {
                services.RemoveAll<TimeProvider>();
                services.AddSingleton(_timeProvider);
            }

            services.AddTransient<IStartupFilter, TestEndpointsStartupFilter>();
        });
    }

    private sealed class TestEndpointsStartupFilter : IStartupFilter
    {
        public Action<IApplicationBuilder> Configure(Action<IApplicationBuilder> next)
        {
            return app =>
            {
                next(app);
                app.UseEndpoints(endpoints =>
                {
                    endpoints.MapGet("/_test/throw-conflict", () =>
                    {
                        throw new ConflictException("Simulated conflict for integration test.");
                    });

                    endpoints.MapGet("/_test/admin-only", () =>
                        Results.Ok(new { message = "Admin access granted." }))
                        .RequireAuthorization(AuthorizationPolicies.AdminOnly);
                });
            };
        }
    }
}
