namespace RotaSync.Application.Features.Auth.DTOs;

public sealed record LoginRequest(string Email, string Password, string? DeviceName = null);

public sealed record RefreshTokenRequest(string RefreshToken, string? DeviceName = null);

public sealed record LogoutRequest(string RefreshToken);

public sealed record UserIdentityDto(Guid Id, string Name, string Email, string Role);

public sealed record AuthResponse(string AccessToken, string RefreshToken, int ExpiresIn, UserIdentityDto User);
