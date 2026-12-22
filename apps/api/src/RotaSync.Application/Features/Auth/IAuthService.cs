using RotaSync.Application.Features.Auth.DTOs;

namespace RotaSync.Application.Features.Auth;

public interface IAuthService
{
    Task<AuthResponse> LoginAsync(LoginRequest request, CancellationToken ct = default);
    Task<AuthResponse> RefreshAsync(RefreshTokenRequest request, CancellationToken ct = default);
    Task LogoutAsync(LogoutRequest request, CancellationToken ct = default);
    Task<UserIdentityDto> GetCurrentUserAsync(CancellationToken ct = default);
}
