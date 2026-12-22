using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Application.Features.Customers;
using RotaSync.Application.Features.Products;
using RotaSync.Application.Features.Sync.DTOs;

namespace RotaSync.Application.Features.Sync;

public sealed class SyncService(
    ICustomerRepository customerRepository,
    IProductRepository productRepository,
    TimeProvider timeProvider) : ISyncService
{
    public async Task<CatalogSnapshotDto> GetSnapshotAsync(CancellationToken ct = default)
    {
        var customers = await customerRepository.GetAllForSnapshotAsync(ct);
        var products = await productRepository.GetAllActiveForSnapshotAsync(ct);

        return new CatalogSnapshotDto(
            customers.Select(CustomerService.ToDto).ToList(),
            products.Select(ProductService.ToDto).ToList(),
            timeProvider.GetUtcNow().UtcDateTime);
    }
}
