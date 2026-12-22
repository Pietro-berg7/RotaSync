using System.Text.Json.Serialization;
using RotaSync.Domain.Users.ValueObjects;

namespace RotaSync.Application.Features.Users.DTOs;

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record ResourcePermissionsDto(
    bool Read,
    bool Create,
    bool Update,
    bool Delete)
{
    public ResourcePermissions ToDomain() => new(Read, Create, Update, Delete);

    public static ResourcePermissionsDto FromDomain(ResourcePermissions permissions) =>
        new(permissions.Read, permissions.Create, permissions.Update, permissions.Delete);
}

[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record UserPermissionsDto(
    ResourcePermissionsDto Orders,
    ResourcePermissionsDto Products,
    ResourcePermissionsDto Customers)
{
    public UserPermissions ToDomain() => new(
        Orders.ToDomain(),
        Products.ToDomain(),
        Customers.ToDomain());

    public static UserPermissionsDto FromDomain(UserPermissions permissions) =>
        new(
            ResourcePermissionsDto.FromDomain(permissions.Orders),
            ResourcePermissionsDto.FromDomain(permissions.Products),
            ResourcePermissionsDto.FromDomain(permissions.Customers));
}
