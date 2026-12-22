using FluentValidation;
using Microsoft.Extensions.DependencyInjection;
using RotaSync.Application.Features.Auth;
using RotaSync.Application.Features.Customers;
using RotaSync.Application.Features.Products;
using RotaSync.Application.Features.Sync;

namespace RotaSync.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        services.AddValidatorsFromAssembly(typeof(DependencyInjection).Assembly);
        services.AddScoped<IAuthService, AuthService>();
        services.AddScoped<ICustomerService, CustomerService>();
        services.AddScoped<IProductService, ProductService>();
        services.AddScoped<ISyncService, SyncService>();

        return services;
    }
}
