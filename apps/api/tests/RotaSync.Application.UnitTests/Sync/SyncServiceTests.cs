using FluentAssertions;
using Moq;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Application.Features.Sync;
using RotaSync.Application.UnitTests.Common;
using RotaSync.Domain.Customers.Entities;
using RotaSync.Domain.Products.Entities;

namespace RotaSync.Application.UnitTests.Sync;

public class SyncServiceTests
{
    [Fact]
    public async Task GetSnapshotAsync_ShouldReturnCustomersActiveProductsAndUtcServerTime()
    {
        var now = new DateTimeOffset(2026, 12, 22, 14, 30, 0, TimeSpan.Zero);
        var timeProvider = new MutableTimeProvider(now);
        var customerRepository = new Mock<ICustomerRepository>();
        var productRepository = new Mock<IProductRepository>();

        var customers = new List<Customer>
        {
            Customer.Create("Padaria Alfa", "52998224725", null, null, "São Paulo", "SP"),
            Customer.Create("Mercado Beta", "11222333000181", null, null, "Curitiba", "PR")
        };
        var products = new List<Product>
        {
            Product.Create("ROT-001", "Produto 1", 10m, 50, isActive: true)
        };

        customerRepository.Setup(r => r.GetAllForSnapshotAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(customers);
        productRepository.Setup(r => r.GetAllActiveForSnapshotAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(products);

        var sut = new SyncService(customerRepository.Object, productRepository.Object, timeProvider);

        var snapshot = await sut.GetSnapshotAsync();

        snapshot.Customers.Should().HaveCount(2);
        snapshot.Products.Should().ContainSingle().Which.Sku.Should().Be("ROT-001");
        snapshot.ServerTime.Should().Be(now.UtcDateTime);
        snapshot.ServerTime.Kind.Should().Be(DateTimeKind.Utc);
    }
}
