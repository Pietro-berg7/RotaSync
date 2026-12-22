using RotaSync.Application.Common.Abstractions.Authentication;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Application.Features.Customers;
using RotaSync.Application.Features.Customers.DTOs;
using RotaSync.Application.Features.Products;
using RotaSync.Application.Features.Products.DTOs;
using RotaSync.Application.Features.Sync.DTOs;
using RotaSync.Domain.Users.Enums;

namespace RotaSync.Application.Features.Sync;

public sealed class SyncService(
    ICustomerRepository customerRepository,
    IProductRepository productRepository,
    IUserRepository userRepository,
    ICurrentUser currentUser,
    TimeProvider timeProvider) : ISyncService
{
    public async Task<CatalogSnapshotDto> GetSnapshotAsync(CancellationToken ct = default)
    {
        var canReadCustomers = false;
        var canReadProducts = false;

        if (currentUser.UserId is { } userId)
        {
            var user = await userRepository.GetByIdAsync(userId, ct);
            if (user is { IsActive: true })
            {
                if (user.Role == UserRole.Admin)
                {
                    canReadCustomers = true;
                    canReadProducts = true;
                }
                else
                {
                    canReadCustomers = user.Permissions.Customers.Read;
                    canReadProducts = user.Permissions.Products.Read;
                }
            }
        }

        IReadOnlyList<CustomerDto> customers = canReadCustomers
            ? (await customerRepository.GetAllForSnapshotAsync(ct)).Select(CustomerService.ToDto).ToList()
            : [];

        IReadOnlyList<ProductDto> products = canReadProducts
            ? (await productRepository.GetAllActiveForSnapshotAsync(ct)).Select(ProductService.ToDto).ToList()
            : [];

        return new CatalogSnapshotDto(
            customers,
            products,
            timeProvider.GetUtcNow().UtcDateTime);
    }
}
