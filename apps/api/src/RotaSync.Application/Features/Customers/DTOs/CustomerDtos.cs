namespace RotaSync.Application.Features.Customers.DTOs;

public sealed record CustomerDto(
    Guid Id,
    string Name,
    string Document,
    string? Email,
    string? Phone,
    string? City,
    string? State,
    DateTime CreatedAt,
    DateTime UpdatedAt);

public sealed record CreateCustomerRequest(
    string Name,
    string Document,
    string? Email = null,
    string? Phone = null,
    string? City = null,
    string? State = null);

public sealed record UpdateCustomerRequest(
    string Name,
    string Document,
    string? Email = null,
    string? Phone = null,
    string? City = null,
    string? State = null);
