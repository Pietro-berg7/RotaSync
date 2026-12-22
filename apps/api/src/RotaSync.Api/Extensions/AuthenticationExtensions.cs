using System.Text;
using Microsoft.AspNetCore.Authentication.JwtBearer;
using Microsoft.Extensions.Options;
using Microsoft.IdentityModel.Tokens;
using RotaSync.Infrastructure.Authentication.Jwt;

namespace RotaSync.Api.Extensions;

public static class AuthenticationExtensions
{
    public static IServiceCollection AddApiAuthentication(
        this IServiceCollection services,
        IConfiguration configuration)
    {
        services.AddOptions<JwtOptions>()
            .Bind(configuration.GetSection(JwtOptions.SectionName));

        services.AddAuthentication(JwtBearerDefaults.AuthenticationScheme)
            .AddJwtBearer();

        services.AddSingleton<IConfigureOptions<JwtBearerOptions>, ConfigureJwtBearerOptions>();

        return services;
    }

    private sealed class ConfigureJwtBearerOptions : IConfigureNamedOptions<JwtBearerOptions>
    {
        private readonly IOptions<JwtOptions> _jwtOptions;
        private readonly TimeProvider _timeProvider;

        public ConfigureJwtBearerOptions(IOptions<JwtOptions> jwtOptions, TimeProvider timeProvider)
        {
            _jwtOptions = jwtOptions;
            _timeProvider = timeProvider;
        }

        public void Configure(string? name, JwtBearerOptions options)
        {
            if (name != JwtBearerDefaults.AuthenticationScheme)
            {
                return;
            }

            var jwt = _jwtOptions.Value;
            if (string.IsNullOrWhiteSpace(jwt.Secret) || jwt.Secret.Length < 32)
            {
                throw new InvalidOperationException("Jwt:Secret must be configured with at least 32 characters.");
            }

            options.MapInboundClaims = false;
            options.TimeProvider = _timeProvider;
            options.TokenValidationParameters = new TokenValidationParameters
            {
                ValidateIssuer = true,
                ValidateAudience = true,
                ValidateLifetime = true,
                ValidateIssuerSigningKey = true,
                ValidIssuer = jwt.Issuer,
                ValidAudience = jwt.Audience,
                IssuerSigningKey = new SymmetricSecurityKey(Encoding.UTF8.GetBytes(jwt.Secret)),
                ClockSkew = TimeSpan.Zero,
                NameClaimType = "sub",
                RoleClaimType = "role",
                LifetimeValidator = (notBefore, expires, _, parameters) =>
                {
                    var now = _timeProvider.GetUtcNow().UtcDateTime;
                    if (notBefore.HasValue && now < notBefore.Value - parameters.ClockSkew)
                    {
                        return false;
                    }

                    if (expires.HasValue && now >= expires.Value + parameters.ClockSkew)
                    {
                        return false;
                    }

                    return true;
                }
            };
        }

        public void Configure(JwtBearerOptions options) => Configure(JwtBearerDefaults.AuthenticationScheme, options);
    }
}
