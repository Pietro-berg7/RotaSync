namespace RotaSync.Api.Extensions;

public static class CorsExtensions
{
    public const string DefaultCorsPolicy = "RotaSyncCors";

    private static readonly string[] DefaultAllowedOrigins =
    [
        "http://localhost:3000",
        "http://localhost:5173"
    ];

    public static IServiceCollection AddApiCors(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        var origins = ResolveAllowedOrigins(configuration);

        services.AddCors(options =>
        {
            options.AddPolicy(DefaultCorsPolicy, policy =>
            {
                policy
                    .WithOrigins(origins)
                    .AllowAnyHeader()
                    .AllowAnyMethod();
            });
        });

        return services;
    }

    public static IApplicationBuilder UseApiCors(this IApplicationBuilder app) =>
        app.UseCors(DefaultCorsPolicy);

    private static string[] ResolveAllowedOrigins(IConfiguration configuration)
    {
        var envOrigins = configuration["CORS_ALLOWED_ORIGINS"];
        if (!string.IsNullOrWhiteSpace(envOrigins))
        {
            var parsed = envOrigins
                .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

            if (parsed.Length > 0)
            {
                return parsed;
            }
        }

        var configuredOrigins = configuration.GetSection("Cors:AllowedOrigins").Get<string[]>();
        if (configuredOrigins is { Length: > 0 })
        {
            var filtered = configuredOrigins
                .Where(o => !string.IsNullOrWhiteSpace(o))
                .Select(o => o.Trim())
                .ToArray();

            if (filtered.Length > 0)
            {
                return filtered;
            }
        }

        return DefaultAllowedOrigins;
    }
}
