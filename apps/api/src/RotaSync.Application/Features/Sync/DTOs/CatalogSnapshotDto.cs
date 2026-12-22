using RotaSync.Application.Features.Customers.DTOs;
using RotaSync.Application.Features.Products.DTOs;

namespace RotaSync.Application.Features.Sync.DTOs;

public sealed record CatalogSnapshotDto(
    IReadOnlyList<CustomerDto> Customers,
    IReadOnlyList<ProductDto> Products,
    DateTime ServerTime);
