using RotaSync.Application.Features.Users.DTOs;

namespace RotaSync.Application.Features.Sellers.DTOs;

public sealed record SellerDto(
    Guid Id,
    string Name,
    string Email,
    bool IsActive,
    DateTime CreatedAt,
    DateTime UpdatedAt,
    UserPermissionsDto Permissions);

public sealed record CreateSellerRequest(
    string Name,
    string Email,
    string Password);

public sealed record UpdateSellerRequest(
    string Name,
    string Email,
    bool IsActive,
    string? Password = null,
    UserPermissionsDto? Permissions = null);

public sealed record SellerQuery(
    string? Search = null,
    bool? OnlyActive = null,
    int Page = 1,
    int PageSize = 20);
