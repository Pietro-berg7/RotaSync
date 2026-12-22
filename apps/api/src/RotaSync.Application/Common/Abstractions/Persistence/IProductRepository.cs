using RotaSync.Domain.Products.Entities;

namespace RotaSync.Application.Common.Abstractions.Persistence;

public interface IProductRepository
{
    Task<Product?> GetByIdAsync(Guid id, CancellationToken ct = default);
    Task<bool> ExistsBySkuAsync(string normalizedSku, Guid? excludeId = null, CancellationToken ct = default);
    Task<(IReadOnlyList<Product> Items, int TotalCount)> GetPagedAsync(string? search, bool? onlyActive, int page, int pageSize, CancellationToken ct = default);
    Task<IReadOnlyList<Product>> GetAllActiveForSnapshotAsync(CancellationToken ct = default);
    Task AddAsync(Product product, CancellationToken ct = default);
}
