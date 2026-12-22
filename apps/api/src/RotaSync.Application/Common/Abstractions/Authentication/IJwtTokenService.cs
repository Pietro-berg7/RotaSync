using RotaSync.Domain.Users.Entities;

namespace RotaSync.Application.Common.Abstractions.Authentication;

public interface IJwtTokenService
{
    string GenerateAccessToken(User user, out int expiresInSeconds);
    string GenerateRefreshToken();
    string HashToken(string rawToken);
}
