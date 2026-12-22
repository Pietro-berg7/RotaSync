using RotaSync.Domain.Common.Exceptions;

namespace RotaSync.Domain.Users.ValueObjects;

public sealed record UserPermissions(
    ResourcePermissions Orders,
    ResourcePermissions Products,
    ResourcePermissions Customers)
{
    public static UserPermissions DefaultSeller() => new(
        Orders: new ResourcePermissions(Read: true, Create: true, Update: false, Delete: false),
        Products: new ResourcePermissions(Read: true, Create: false, Update: false, Delete: false),
        Customers: new ResourcePermissions(Read: true, Create: false, Update: false, Delete: false));

    public static UserPermissions FullAccess() => new(
        Orders: new ResourcePermissions(Read: true, Create: true, Update: true, Delete: true),
        Products: new ResourcePermissions(Read: true, Create: true, Update: true, Delete: true),
        Customers: new ResourcePermissions(Read: true, Create: true, Update: true, Delete: true));

    public static UserPermissions None() => new(
        Orders: new ResourcePermissions(Read: false, Create: false, Update: false, Delete: false),
        Products: new ResourcePermissions(Read: false, Create: false, Update: false, Delete: false),
        Customers: new ResourcePermissions(Read: false, Create: false, Update: false, Delete: false));

    public IReadOnlyList<string> GetDependencyViolations()
    {
        var violations = new List<string>();

        CheckReadDependency("orders", Orders, violations);
        CheckReadDependency("products", Products, violations);
        CheckReadDependency("customers", Customers, violations);

        if ((Orders.Create || Orders.Update) && (!Customers.Read || !Products.Read))
        {
            violations.Add("Creating or updating orders requires read permission on both customers and products.");
        }

        return violations;
    }

    public void ValidateDependencies()
    {
        var violations = GetDependencyViolations();
        if (violations.Count > 0)
        {
            throw new DomainException(string.Join(" ", violations));
        }
    }

    public bool Allows(string resource, string action) => resource?.ToLowerInvariant() switch
    {
        "orders" => Orders.Allows(action),
        "products" => Products.Allows(action),
        "customers" => Customers.Allows(action),
        _ => false
    };

    private static void CheckReadDependency(string resourceName, ResourcePermissions perms, List<string> violations)
    {
        if ((perms.Create || perms.Update || perms.Delete) && !perms.Read)
        {
            violations.Add($"Resource '{resourceName}' requires read permission when create, update, or delete is enabled.");
        }
    }
}
