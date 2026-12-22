using RotaSync.Domain.Auditing.Entities;

namespace RotaSync.Application.Common.Abstractions.Persistence;

public interface IAuditLogRepository
{
    Task AddAsync(AuditLog auditLog, CancellationToken ct = default);
}
