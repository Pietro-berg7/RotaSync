using FluentAssertions;
using NetArchTest.Rules;
using RotaSync.Api.Middleware;
using RotaSync.Domain.Common.Entities;
using RotaSync.Infrastructure.Persistence.Context;

namespace RotaSync.ArchitectureTests;

public class LayerDependencyTests
{
    private static readonly string DomainNamespace = typeof(Entity).Assembly.GetName().Name!;
    private static readonly string ApplicationNamespace = typeof(Application.DependencyInjection).Assembly.GetName().Name!;
    private static readonly string InfrastructureNamespace = typeof(ApplicationDbContext).Assembly.GetName().Name!;
    private static readonly string ApiNamespace = typeof(GlobalExceptionHandler).Assembly.GetName().Name!;

    [Fact]
    public void Domain_ShouldNotDependOnOtherLayers()
    {
        var result = Types.InAssembly(typeof(Entity).Assembly)
            .ShouldNot()
            .HaveDependencyOnAny(ApplicationNamespace, InfrastructureNamespace, ApiNamespace)
            .GetResult();

        result.IsSuccessful.Should().BeTrue();
    }

    [Fact]
    public void Application_ShouldNotDependOnInfrastructureOrApi()
    {
        var result = Types.InAssembly(typeof(Application.DependencyInjection).Assembly)
            .ShouldNot()
            .HaveDependencyOnAny(InfrastructureNamespace, ApiNamespace)
            .GetResult();

        result.IsSuccessful.Should().BeTrue();
    }

    [Fact]
    public void Infrastructure_ShouldNotDependOnApi()
    {
        var result = Types.InAssembly(typeof(ApplicationDbContext).Assembly)
            .ShouldNot()
            .HaveDependencyOn(ApiNamespace)
            .GetResult();

        result.IsSuccessful.Should().BeTrue();
    }
}
