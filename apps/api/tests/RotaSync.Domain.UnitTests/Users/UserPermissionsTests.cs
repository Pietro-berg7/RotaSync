using FluentAssertions;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Users.Entities;
using RotaSync.Domain.Users.Enums;
using RotaSync.Domain.Users.ValueObjects;

namespace RotaSync.Domain.UnitTests.Users;

public class UserPermissionsTests
{
    [Fact]
    public void DefaultSeller_ShouldGrantExpectedPermissions()
    {
        var permissions = UserPermissions.DefaultSeller();

        permissions.Orders.Should().Be(new ResourcePermissions(Read: true, Create: true, Update: false, Delete: false));
        permissions.Products.Should().Be(new ResourcePermissions(Read: true, Create: false, Update: false, Delete: false));
        permissions.Customers.Should().Be(new ResourcePermissions(Read: true, Create: false, Update: false, Delete: false));
        permissions.GetDependencyViolations().Should().BeEmpty();
    }

    [Fact]
    public void FullAccess_ShouldGrantAllPermissions()
    {
        var permissions = UserPermissions.FullAccess();
        var allTrue = new ResourcePermissions(Read: true, Create: true, Update: true, Delete: true);

        permissions.Orders.Should().Be(allTrue);
        permissions.Products.Should().Be(allTrue);
        permissions.Customers.Should().Be(allTrue);
        permissions.GetDependencyViolations().Should().BeEmpty();
    }

    [Fact]
    public void None_ShouldDenyAllPermissions()
    {
        var permissions = UserPermissions.None();
        var allFalse = new ResourcePermissions(Read: false, Create: false, Update: false, Delete: false);

        permissions.Orders.Should().Be(allFalse);
        permissions.Products.Should().Be(allFalse);
        permissions.Customers.Should().Be(allFalse);
        permissions.GetDependencyViolations().Should().BeEmpty();
    }

    [Theory]
    [InlineData("orders", "create")]
    [InlineData("orders", "update")]
    [InlineData("orders", "delete")]
    [InlineData("products", "create")]
    [InlineData("products", "update")]
    [InlineData("products", "delete")]
    [InlineData("customers", "create")]
    [InlineData("customers", "update")]
    [InlineData("customers", "delete")]
    public void GetDependencyViolations_WhenMutateEnabledWithoutRead_ShouldReportViolation(string resource, string action)
    {
        var target = new ResourcePermissions(
            Read: false,
            Create: action == "create",
            Update: action == "update",
            Delete: action == "delete");

        var readOnly = new ResourcePermissions(Read: true, Create: false, Update: false, Delete: false);
        var permissions = resource switch
        {
            "orders" => new UserPermissions(target, readOnly, readOnly),
            "products" => new UserPermissions(readOnly, target, readOnly),
            _ => new UserPermissions(readOnly, readOnly, target)
        };

        var violations = permissions.GetDependencyViolations();
        violations.Should().ContainSingle().Which.Should().Contain(resource);

        var act = () => permissions.ValidateDependencies();
        act.Should().Throw<DomainException>().WithMessage($"*{resource}*");
    }

    [Theory]
    [InlineData(true, false, false, true)]
    [InlineData(true, false, true, false)]
    [InlineData(false, true, false, true)]
    [InlineData(false, true, true, false)]
    [InlineData(true, true, false, false)]
    public void GetDependencyViolations_WhenOrderCreateOrUpdateWithoutCustomerOrProductRead_ShouldReportViolation(
        bool canCreateOrder,
        bool canUpdateOrder,
        bool canReadCustomers,
        bool canReadProducts)
    {
        var permissions = new UserPermissions(
            Orders: new ResourcePermissions(Read: true, Create: canCreateOrder, Update: canUpdateOrder, Delete: false),
            Products: new ResourcePermissions(Read: canReadProducts, Create: false, Update: false, Delete: false),
            Customers: new ResourcePermissions(Read: canReadCustomers, Create: false, Update: false, Delete: false));

        var violations = permissions.GetDependencyViolations();
        violations.Should().ContainSingle()
            .Which.Should().Contain("customers").And.Contain("products");

        var act = () => permissions.ValidateDependencies();
        act.Should().Throw<DomainException>();
    }

    [Theory]
    [InlineData("orders", "read", true)]
    [InlineData("ORDERS", "CREATE", true)]
    [InlineData("Orders", "Update", false)]
    [InlineData("orders", "delete", false)]
    [InlineData("products", "read", true)]
    [InlineData("products", "create", false)]
    [InlineData("customers", "read", true)]
    [InlineData("customers", "delete", false)]
    [InlineData("unknown", "read", false)]
    [InlineData("orders", "unknown", false)]
    public void Allows_ShouldBeCaseInsensitiveAndMatchConfiguredFlags(string resource, string action, bool expected)
    {
        var permissions = UserPermissions.DefaultSeller();

        permissions.Allows(resource, action).Should().Be(expected);
    }

    [Fact]
    public void UserCreate_ShouldAssignPermissionsBasedOnRole()
    {
        var admin = User.Create("Admin", "admin@rotasync.dev", "hash", UserRole.Admin);
        var seller = User.Create("Seller", "seller@rotasync.dev", "hash", UserRole.Seller);

        admin.Permissions.Should().Be(UserPermissions.FullAccess());
        seller.Permissions.Should().Be(UserPermissions.DefaultSeller());
    }

    [Fact]
    public void UpdatePermissions_ForSeller_ShouldUpdateWhenValid()
    {
        var seller = User.Create("Seller", "seller@rotasync.dev", "hash", UserRole.Seller);
        var updated = new UserPermissions(
            Orders: new ResourcePermissions(Read: true, Create: true, Update: true, Delete: true),
            Products: new ResourcePermissions(Read: true, Create: true, Update: false, Delete: false),
            Customers: new ResourcePermissions(Read: true, Create: false, Update: true, Delete: false));

        seller.UpdatePermissions(updated);

        seller.Permissions.Should().Be(updated);
    }

    [Fact]
    public void UpdatePermissions_ForAdmin_ShouldThrowDomainException()
    {
        var admin = User.Create("Admin", "admin@rotasync.dev", "hash", UserRole.Admin);

        var act = () => admin.UpdatePermissions(UserPermissions.DefaultSeller());

        act.Should().Throw<DomainException>().WithMessage("*Admin permissions cannot be restricted*");
        admin.Permissions.Should().Be(UserPermissions.FullAccess());
    }

    [Fact]
    public void UpdatePermissions_WhenNull_ShouldThrowArgumentNullException()
    {
        var seller = User.Create("Seller", "seller@rotasync.dev", "hash", UserRole.Seller);

        var act = () => seller.UpdatePermissions(null!);

        act.Should().Throw<ArgumentNullException>();
    }

    [Fact]
    public void UpdatePermissions_WhenDependenciesInvalid_ShouldThrowDomainException()
    {
        var seller = User.Create("Seller", "seller@rotasync.dev", "hash", UserRole.Seller);
        var invalid = new UserPermissions(
            Orders: new ResourcePermissions(Read: false, Create: true, Update: false, Delete: false),
            Products: new ResourcePermissions(Read: true, Create: false, Update: false, Delete: false),
            Customers: new ResourcePermissions(Read: true, Create: false, Update: false, Delete: false));

        var act = () => seller.UpdatePermissions(invalid);

        act.Should().Throw<DomainException>();
        seller.Permissions.Should().Be(UserPermissions.DefaultSeller());
    }
}
