using RotaSync.Domain.Users.Entities;

namespace RotaSync.Application.Common.Abstractions.Persistence;

public interface IUserRepository
{
    Task<User?> GetByEmailAsync(string normalizedEmail, CancellationToken ct = default);
    Task<User?> GetByIdAsync(Guid id, CancellationToken ct = default);
    Task<bool> ExistsByEmailAsync(string normalizedEmail, Guid? excludeId = null, CancellationToken ct = default);
    Task<User?> GetSellerByIdAsync(Guid id, CancellationToken ct = default);
    Task<(IReadOnlyList<User> Items, int TotalCount)> GetSellersPagedAsync(string? search, bool? onlyActive, int page, int pageSize, CancellationToken ct = default);
    Task AddAsync(User user, CancellationToken ct = default);
}
