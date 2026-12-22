using Microsoft.AspNetCore.Authorization;
using RotaSync.Api.Authorization;
using RotaSync.Domain.Users.Enums;

namespace RotaSync.Api.Extensions;

public static class AuthorizationExtensions
{
    public static IServiceCollection AddApiAuthorization(this IServiceCollection services)
    {
        services.AddScoped<IAuthorizationHandler, PermissionAuthorizationHandler>();

        services.AddAuthorization(options =>
        {
            options.AddPolicy(
                AuthorizationPolicies.AdminOnly,
                policy => policy.RequireRole(nameof(UserRole.Admin)));

            options.AddPolicy(
                AuthorizationPolicies.SellerOrAdmin,
                policy => policy.RequireRole(nameof(UserRole.Admin), nameof(UserRole.Seller)));

            AddPermissionPolicy(options, PermissionPolicies.OrdersRead, "orders", "read");
            AddPermissionPolicy(options, PermissionPolicies.OrdersCreate, "orders", "create");
            AddPermissionPolicy(options, PermissionPolicies.OrdersUpdate, "orders", "update");
            AddPermissionPolicy(options, PermissionPolicies.OrdersDelete, "orders", "delete");

            AddPermissionPolicy(options, PermissionPolicies.ProductsRead, "products", "read");
            AddPermissionPolicy(options, PermissionPolicies.ProductsCreate, "products", "create");
            AddPermissionPolicy(options, PermissionPolicies.ProductsUpdate, "products", "update");
            AddPermissionPolicy(options, PermissionPolicies.ProductsDelete, "products", "delete");

            AddPermissionPolicy(options, PermissionPolicies.CustomersRead, "customers", "read");
            AddPermissionPolicy(options, PermissionPolicies.CustomersCreate, "customers", "create");
            AddPermissionPolicy(options, PermissionPolicies.CustomersUpdate, "customers", "update");
            AddPermissionPolicy(options, PermissionPolicies.CustomersDelete, "customers", "delete");
        });

        return services;
    }

    private static void AddPermissionPolicy(
        AuthorizationOptions options,
        string policyName,
        string resource,
        string action)
    {
        options.AddPolicy(
            policyName,
            policy => policy
                .RequireAuthenticatedUser()
                .AddRequirements(new PermissionRequirement(resource, action)));
    }
}
