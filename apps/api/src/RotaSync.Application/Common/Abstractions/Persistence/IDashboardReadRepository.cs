using RotaSync.Application.Features.Dashboard.DTOs;

namespace RotaSync.Application.Common.Abstractions.Persistence;

public interface IDashboardReadRepository
{
    Task<DashboardSummaryDto> GetSummaryAsync(DateTime fromUtc, DateTime toExclusiveUtc, CancellationToken ct = default);
}
