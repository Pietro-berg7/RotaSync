using Microsoft.EntityFrameworkCore;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Domain.Auditing.Entities;
using RotaSync.Infrastructure.Persistence.Context;

namespace RotaSync.Infrastructure.Persistence.Repositories;

public sealed class AuditLogRepository : IAuditLogRepository
{
    private readonly ApplicationDbContext _dbContext;

    public AuditLogRepository(ApplicationDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    public async Task AddAsync(AuditLog auditLog, CancellationToken ct = default)
    {
        await _dbContext.AuditLogs.AddAsync(auditLog, ct);
    }

    public async Task<IReadOnlyList<AuditLog>> GetByEntityAsync(
        string entity,
        Guid entityId,
        CancellationToken ct = default)
    {
        return await _dbContext.AuditLogs
            .AsNoTracking()
            .Where(log => log.Entity == entity && log.EntityId == entityId)
            .OrderByDescending(log => log.CreatedAt)
            .ThenByDescending(log => log.Id)
            .ToListAsync(ct);
    }
}
