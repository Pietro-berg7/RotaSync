namespace RotaSync.Api.Authorization;

public static class PermissionPolicies
{
    public const string OrdersRead = "Permissions.Orders.Read";
    public const string OrdersCreate = "Permissions.Orders.Create";
    public const string OrdersUpdate = "Permissions.Orders.Update";
    public const string OrdersDelete = "Permissions.Orders.Delete";

    public const string ProductsRead = "Permissions.Products.Read";
    public const string ProductsCreate = "Permissions.Products.Create";
    public const string ProductsUpdate = "Permissions.Products.Update";
    public const string ProductsDelete = "Permissions.Products.Delete";

    public const string CustomersRead = "Permissions.Customers.Read";
    public const string CustomersCreate = "Permissions.Customers.Create";
    public const string CustomersUpdate = "Permissions.Customers.Update";
    public const string CustomersDelete = "Permissions.Customers.Delete";
}
