using RotaSync.Application.Features.Dashboard.DTOs;

namespace RotaSync.Application.Features.Dashboard;

public interface IDashboardService
{
    Task<DashboardSummaryDto> GetSummaryAsync(DateOnly from, DateOnly to, CancellationToken ct = default);
}
