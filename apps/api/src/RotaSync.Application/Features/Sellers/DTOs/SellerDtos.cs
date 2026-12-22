namespace RotaSync.Application.Features.Sellers.DTOs;

public sealed record SellerDto(
    Guid Id,
    string Name,
    string Email,
    bool IsActive,
    DateTime CreatedAt,
    DateTime UpdatedAt);

public sealed record CreateSellerRequest(
    string Name,
    string Email,
    string Password);

public sealed record UpdateSellerRequest(
    string Name,
    string Email,
    bool IsActive,
    string? Password = null);

public sealed record SellerQuery(
    string? Search = null,
    bool? OnlyActive = null,
    int Page = 1,
    int PageSize = 20);
