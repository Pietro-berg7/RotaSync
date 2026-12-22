using RotaSync.Api.Authorization;
using RotaSync.Domain.Users.Enums;

namespace RotaSync.Api.Extensions;

public static class AuthorizationExtensions
{
    public static IServiceCollection AddApiAuthorization(this IServiceCollection services)
    {
        services.AddAuthorization(options =>
        {
            options.AddPolicy(
                AuthorizationPolicies.AdminOnly,
                policy => policy.RequireRole(nameof(UserRole.Admin)));

            options.AddPolicy(
                AuthorizationPolicies.SellerOrAdmin,
                policy => policy.RequireRole(nameof(UserRole.Admin), nameof(UserRole.Seller)));
        });

        return services;
    }
}
