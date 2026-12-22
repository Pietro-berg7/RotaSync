using FluentAssertions;
using Microsoft.Extensions.DependencyInjection;

namespace RotaSync.Application.UnitTests;

public class DependencyInjectionTests
{
    [Fact]
    public void AddApplication_ShouldReturnServiceCollection()
    {
        var services = new ServiceCollection();

        var result = services.AddApplication();

        result.Should().BeSameAs(services);
    }
}
