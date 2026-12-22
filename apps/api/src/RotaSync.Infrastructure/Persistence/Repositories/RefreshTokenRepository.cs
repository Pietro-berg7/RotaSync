using Microsoft.EntityFrameworkCore;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Domain.Users.Entities;
using RotaSync.Infrastructure.Persistence.Context;

namespace RotaSync.Infrastructure.Persistence.Repositories;

public sealed class RefreshTokenRepository : IRefreshTokenRepository
{
    private readonly ApplicationDbContext _dbContext;

    public RefreshTokenRepository(ApplicationDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    public Task<RefreshToken?> GetByTokenHashAsync(string tokenHash, CancellationToken cancellationToken = default)
    {
        return _dbContext.RefreshTokens
            .FirstOrDefaultAsync(token => token.TokenHash == tokenHash, cancellationToken);
    }

    public Task<RefreshToken?> GetByTokenHashForUpdateAsync(string tokenHash, CancellationToken cancellationToken = default)
    {
        return _dbContext.RefreshTokens
            .FromSqlInterpolated($"SELECT * FROM refresh_tokens WHERE \"TokenHash\" = {tokenHash} FOR UPDATE")
            .FirstOrDefaultAsync(cancellationToken);
    }

    public async Task AddAsync(RefreshToken refreshToken, CancellationToken cancellationToken = default)
    {
        await _dbContext.RefreshTokens.AddAsync(refreshToken, cancellationToken);
    }

    public async Task RevokeFamilyAsync(Guid familyId, DateTime revokedAtUtc, CancellationToken cancellationToken = default)
    {
        var activeFamilyTokens = await _dbContext.RefreshTokens
            .FromSqlInterpolated($"SELECT * FROM refresh_tokens WHERE \"FamilyId\" = {familyId} AND \"RevokedAt\" IS NULL ORDER BY \"Id\" FOR UPDATE")
            .ToListAsync(cancellationToken);

        foreach (var token in activeFamilyTokens)
        {
            token.Revoke(revokedAtUtc);
        }
    }

    public async Task RevokeAllByUserIdAsync(Guid userId, DateTime revokedAt, CancellationToken ct = default)
    {
        var activeTokens = await _dbContext.RefreshTokens
            .Where(token => token.UserId == userId && token.RevokedAt == null)
            .ToListAsync(ct);

        foreach (var token in activeTokens)
        {
            token.Revoke(revokedAt);
        }
    }
}
