using Microsoft.EntityFrameworkCore;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Domain.Users.Entities;
using RotaSync.Domain.Users.Enums;
using RotaSync.Infrastructure.Persistence.Context;

namespace RotaSync.Infrastructure.Persistence.Repositories;

public sealed class UserRepository : IUserRepository
{
    private readonly ApplicationDbContext _dbContext;

    public UserRepository(ApplicationDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    public Task<User?> GetByEmailAsync(string email, CancellationToken cancellationToken = default)
    {
        var normalizedEmail = email.Trim().ToLowerInvariant();
        return _dbContext.Users
            .FirstOrDefaultAsync(user => user.Email == normalizedEmail, cancellationToken);
    }

    public Task<User?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return _dbContext.Users
            .FirstOrDefaultAsync(user => user.Id == id, cancellationToken);
    }

    public Task<bool> ExistsByEmailAsync(string normalizedEmail, Guid? excludeId = null, CancellationToken ct = default)
    {
        return _dbContext.Users.AnyAsync(
            user => user.Email == normalizedEmail && (excludeId == null || user.Id != excludeId.Value),
            ct);
    }

    public Task<User?> GetSellerByIdAsync(Guid id, CancellationToken ct = default)
    {
        return _dbContext.Users
            .FirstOrDefaultAsync(user => user.Id == id && user.Role == UserRole.Seller, ct);
    }

    public async Task<(IReadOnlyList<User> Items, int TotalCount)> GetSellersPagedAsync(
        string? search,
        bool? onlyActive,
        int page,
        int pageSize,
        CancellationToken ct = default)
    {
        var query = _dbContext.Users
            .AsNoTracking()
            .Where(user => user.Role == UserRole.Seller);

        if (onlyActive.HasValue)
        {
            query = query.Where(user => user.IsActive == onlyActive.Value);
        }

        if (!string.IsNullOrWhiteSpace(search))
        {
            var trimmed = search.Trim();
            var pattern = $"%{EscapeLikePattern(trimmed)}%";
            query = query.Where(user =>
                EF.Functions.ILike(user.Name, pattern) ||
                EF.Functions.ILike(user.Email, pattern));
        }

        var totalCount = await query.CountAsync(ct);

        var items = await query
            .OrderBy(user => user.Name)
            .ThenBy(user => user.Email)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(ct);

        return (items, totalCount);
    }

    public async Task AddAsync(User user, CancellationToken cancellationToken = default)
    {
        await _dbContext.Users.AddAsync(user, cancellationToken);
    }

    private static string EscapeLikePattern(string value)
    {
        return value
            .Replace("\\", "\\\\")
            .Replace("%", "\\%")
            .Replace("_", "\\_");
    }
}
