using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Application.Features.Dashboard.DTOs;
using RotaSync.Domain.Common.Exceptions;

namespace RotaSync.Application.Features.Dashboard;

public sealed class DashboardService(
    IDashboardReadRepository dashboardReadRepository) : IDashboardService
{
    public Task<DashboardSummaryDto> GetSummaryAsync(DateOnly from, DateOnly to, CancellationToken ct = default)
    {
        if (from > to)
        {
            throw new DomainException("Start date cannot be greater than end date.");
        }

        var fromUtc = DateTime.SpecifyKind(from.ToDateTime(TimeOnly.MinValue), DateTimeKind.Utc);
        var toExclusiveUtc = DateTime.SpecifyKind(to.AddDays(1).ToDateTime(TimeOnly.MinValue), DateTimeKind.Utc);

        return dashboardReadRepository.GetSummaryAsync(fromUtc, toExclusiveUtc, ct);
    }
}
