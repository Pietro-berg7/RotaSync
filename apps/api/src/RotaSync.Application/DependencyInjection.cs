using FluentValidation;
using Microsoft.Extensions.DependencyInjection;
using RotaSync.Application.Features.Auth;
using RotaSync.Application.Features.Customers;
using RotaSync.Application.Features.Dashboard;
using RotaSync.Application.Features.Orders;
using RotaSync.Application.Features.Products;
using RotaSync.Application.Features.Sellers;
using RotaSync.Application.Features.Sync;
using RotaSync.Domain.Orders.Services;

namespace RotaSync.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        services.AddValidatorsFromAssembly(typeof(DependencyInjection).Assembly);
        services.AddScoped<StockDomainService>();
        services.AddScoped<IAuthService, AuthService>();
        services.AddScoped<ICustomerService, CustomerService>();
        services.AddScoped<IProductService, ProductService>();
        services.AddScoped<ISellerService, SellerService>();
        services.AddScoped<IOrderService, OrderService>();
        services.AddScoped<IDashboardService, DashboardService>();
        services.AddScoped<ISyncService, SyncService>();

        return services;
    }
}
