using RotaSync.Domain.Users.Entities;

namespace RotaSync.Application.Common.Abstractions.Persistence;

public interface IRefreshTokenRepository
{
    Task<RefreshToken?> GetByTokenHashAsync(string tokenHash, CancellationToken ct = default);
    Task<RefreshToken?> GetByTokenHashForUpdateAsync(string tokenHash, CancellationToken cancellationToken = default);
    Task AddAsync(RefreshToken token, CancellationToken ct = default);
    Task RevokeFamilyAsync(Guid familyId, DateTime revokedAt, CancellationToken ct = default);
    Task RevokeAllByUserIdAsync(Guid userId, DateTime revokedAt, CancellationToken ct = default);
}
