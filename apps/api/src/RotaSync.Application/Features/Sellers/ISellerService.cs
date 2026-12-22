using RotaSync.Application.Common.Models;
using RotaSync.Application.Features.Sellers.DTOs;

namespace RotaSync.Application.Features.Sellers;

public interface ISellerService
{
    Task<PagedResult<SellerDto>> GetPagedAsync(string? search, bool? onlyActive, int page, int pageSize, CancellationToken ct = default);
    Task<SellerDto> GetByIdAsync(Guid id, CancellationToken ct = default);
    Task<SellerDto> CreateAsync(CreateSellerRequest request, CancellationToken ct = default);
    Task<SellerDto> UpdateAsync(Guid id, UpdateSellerRequest request, CancellationToken ct = default);
    Task DeleteAsync(Guid id, CancellationToken ct = default);
}
