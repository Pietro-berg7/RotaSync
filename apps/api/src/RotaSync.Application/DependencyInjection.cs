using FluentValidation;
using Microsoft.Extensions.DependencyInjection;
using RotaSync.Application.Features.Auth;

namespace RotaSync.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        services.AddValidatorsFromAssembly(typeof(DependencyInjection).Assembly);
        services.AddScoped<IAuthService, AuthService>();

        return services;
    }
}
