using FluentAssertions;
using Moq;
using RotaSync.Application.Common.Abstractions.Authentication;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Application.Features.Sync;
using RotaSync.Application.UnitTests.Common;
using RotaSync.Domain.Customers.Entities;
using RotaSync.Domain.Products.Entities;
using RotaSync.Domain.Users.Entities;
using RotaSync.Domain.Users.Enums;
using RotaSync.Domain.Users.ValueObjects;

namespace RotaSync.Application.UnitTests.Sync;

public class SyncServiceTests
{
    private readonly DateTimeOffset _now = new(2026, 12, 22, 14, 30, 0, TimeSpan.Zero);
    private readonly Mock<ICustomerRepository> _customerRepository = new();
    private readonly Mock<IProductRepository> _productRepository = new();
    private readonly Mock<IUserRepository> _userRepository = new();
    private readonly Mock<ICurrentUser> _currentUser = new();

    public SyncServiceTests()
    {
        var customers = new List<Customer>
        {
            Customer.Create("Padaria Alfa", "52998224725", null, null, "São Paulo", "SP"),
            Customer.Create("Mercado Beta", "11222333000181", null, null, "Curitiba", "PR")
        };
        var products = new List<Product>
        {
            Product.Create("ROT-001", "Produto 1", 10m, 50, isActive: true)
        };

        _customerRepository.Setup(r => r.GetAllForSnapshotAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(customers);
        _productRepository.Setup(r => r.GetAllActiveForSnapshotAsync(It.IsAny<CancellationToken>()))
            .ReturnsAsync(products);
    }

    private SyncService CreateSut() =>
        new(
            _customerRepository.Object,
            _productRepository.Object,
            _userRepository.Object,
            _currentUser.Object,
            new MutableTimeProvider(_now));

    [Fact]
    public async Task GetSnapshotAsync_ForAdmin_ShouldReturnCustomersActiveProductsAndUtcServerTime()
    {
        var admin = User.Create("Admin", "admin@rotasync.dev", "hash", UserRole.Admin);
        _currentUser.SetupGet(u => u.UserId).Returns(admin.Id);
        _userRepository.Setup(r => r.GetByIdAsync(admin.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(admin);

        var snapshot = await CreateSut().GetSnapshotAsync();

        snapshot.Customers.Should().HaveCount(2);
        snapshot.Products.Should().ContainSingle().Which.Sku.Should().Be("ROT-001");
        snapshot.ServerTime.Should().Be(_now.UtcDateTime);
        snapshot.ServerTime.Kind.Should().Be(DateTimeKind.Utc);
    }

    [Fact]
    public async Task GetSnapshotAsync_WhenSellerHasBothReadRevoked_ShouldReturnEmptyListsAndKeepServerTime()
    {
        var seller = User.Create("Seller", "seller@rotasync.dev", "hash", UserRole.Seller);
        seller.UpdatePermissions(UserPermissions.None());
        _currentUser.SetupGet(u => u.UserId).Returns(seller.Id);
        _userRepository.Setup(r => r.GetByIdAsync(seller.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(seller);

        var snapshot = await CreateSut().GetSnapshotAsync();

        snapshot.Customers.Should().BeEmpty();
        snapshot.Products.Should().BeEmpty();
        snapshot.ServerTime.Should().Be(_now.UtcDateTime);
        snapshot.ServerTime.Kind.Should().Be(DateTimeKind.Utc);
        _customerRepository.Verify(r => r.GetAllForSnapshotAsync(It.IsAny<CancellationToken>()), Times.Never);
        _productRepository.Verify(r => r.GetAllActiveForSnapshotAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task GetSnapshotAsync_WhenSellerOnlyHasProductsRead_ShouldReturnOnlyProductsAndServerTime()
    {
        var seller = User.Create("Seller", "seller@rotasync.dev", "hash", UserRole.Seller);
        seller.UpdatePermissions(new UserPermissions(
            Orders: new ResourcePermissions(Read: false, Create: false, Update: false, Delete: false),
            Products: new ResourcePermissions(Read: true, Create: false, Update: false, Delete: false),
            Customers: new ResourcePermissions(Read: false, Create: false, Update: false, Delete: false)));
        _currentUser.SetupGet(u => u.UserId).Returns(seller.Id);
        _userRepository.Setup(r => r.GetByIdAsync(seller.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(seller);

        var snapshot = await CreateSut().GetSnapshotAsync();

        snapshot.Customers.Should().BeEmpty();
        snapshot.Products.Should().ContainSingle().Which.Sku.Should().Be("ROT-001");
        snapshot.ServerTime.Should().Be(_now.UtcDateTime);
        _customerRepository.Verify(r => r.GetAllForSnapshotAsync(It.IsAny<CancellationToken>()), Times.Never);
        _productRepository.Verify(r => r.GetAllActiveForSnapshotAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task GetSnapshotAsync_WhenSellerOnlyHasCustomersRead_ShouldReturnOnlyCustomersAndServerTime()
    {
        var seller = User.Create("Seller", "seller@rotasync.dev", "hash", UserRole.Seller);
        seller.UpdatePermissions(new UserPermissions(
            Orders: new ResourcePermissions(Read: false, Create: false, Update: false, Delete: false),
            Products: new ResourcePermissions(Read: false, Create: false, Update: false, Delete: false),
            Customers: new ResourcePermissions(Read: true, Create: false, Update: false, Delete: false)));
        _currentUser.SetupGet(u => u.UserId).Returns(seller.Id);
        _userRepository.Setup(r => r.GetByIdAsync(seller.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(seller);

        var snapshot = await CreateSut().GetSnapshotAsync();

        snapshot.Customers.Should().HaveCount(2);
        snapshot.Products.Should().BeEmpty();
        snapshot.ServerTime.Should().Be(_now.UtcDateTime);
        _customerRepository.Verify(r => r.GetAllForSnapshotAsync(It.IsAny<CancellationToken>()), Times.Once);
        _productRepository.Verify(r => r.GetAllActiveForSnapshotAsync(It.IsAny<CancellationToken>()), Times.Never);
    }
}
