using Microsoft.Extensions.DependencyInjection;

namespace RotaSync.Application;

public static class DependencyInjection
{
    public static IServiceCollection AddApplication(this IServiceCollection services)
    {
        return services;
    }
}
