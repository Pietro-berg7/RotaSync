using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using RotaSync.Domain.Common.Exceptions;

namespace RotaSync.Api.IntegrationTests.Fixtures;

public sealed class RotaSyncWebApplicationFactory : WebApplicationFactory<Program>
{
    private readonly string _connectionString;
    private readonly bool _autoMigrate;

    public RotaSyncWebApplicationFactory(string connectionString, bool autoMigrate = true)
    {
        _connectionString = connectionString;
        _autoMigrate = autoMigrate;
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("ConnectionStrings:DefaultConnection", _connectionString);
        builder.UseSetting("Database:AutoMigrate", _autoMigrate.ToString());

        builder.ConfigureServices(services =>
        {
            services.AddTransient<IStartupFilter, TestConflictEndpointStartupFilter>();
        });
    }

    private sealed class TestConflictEndpointStartupFilter : IStartupFilter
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
                });
            };
        }
    }
}
