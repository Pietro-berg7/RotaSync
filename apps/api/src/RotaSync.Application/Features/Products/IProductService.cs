using RotaSync.Application.Common.Models;
using RotaSync.Application.Features.Products.DTOs;

namespace RotaSync.Application.Features.Products;

public interface IProductService
{
    Task<PagedResult<ProductDto>> GetPagedAsync(string? search, bool? onlyActive, int page, int pageSize, CancellationToken ct = default);
    Task<ProductDto> GetByIdAsync(Guid id, CancellationToken ct = default);
    Task<ProductDto> CreateAsync(CreateProductRequest request, CancellationToken ct = default);
    Task<ProductDto> UpdateAsync(Guid id, UpdateProductRequest request, CancellationToken ct = default);
    Task DeleteAsync(Guid id, CancellationToken ct = default);
    Task<ProductDto> AdjustStockAsync(Guid id, AdjustStockRequest request, CancellationToken ct = default);
}
