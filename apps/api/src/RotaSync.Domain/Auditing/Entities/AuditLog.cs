using RotaSync.Domain.Common.Entities;
using RotaSync.Domain.Common.Exceptions;

namespace RotaSync.Domain.Auditing.Entities;

public class AuditLog : Entity
{
    public Guid UserId { get; private set; }
    public string Entity { get; private set; } = string.Empty;
    public Guid EntityId { get; private set; }
    public string Action { get; private set; } = string.Empty;
    public string Before { get; private set; } = "{}";
    public string After { get; private set; } = "{}";
    public DateTime CreatedAt { get; private set; }

    private AuditLog() { }

    public static AuditLog Create(
        Guid userId,
        string entity,
        Guid entityId,
        string action,
        string beforeJson,
        string afterJson,
        DateTime createdAt)
    {
        if (string.IsNullOrWhiteSpace(entity))
        {
            throw new DomainException("Audit entity is required.");
        }

        if (entityId == Guid.Empty)
        {
            throw new DomainException("Audit entity ID is required.");
        }

        if (string.IsNullOrWhiteSpace(action))
        {
            throw new DomainException("Audit action is required.");
        }

        var utcCreatedAt = createdAt.Kind switch
        {
            DateTimeKind.Utc => createdAt,
            DateTimeKind.Local => createdAt.ToUniversalTime(),
            _ => DateTime.SpecifyKind(createdAt, DateTimeKind.Utc)
        };

        return new AuditLog
        {
            UserId = userId,
            Entity = entity.Trim(),
            EntityId = entityId,
            Action = action.Trim(),
            Before = string.IsNullOrWhiteSpace(beforeJson) ? "{}" : beforeJson,
            After = string.IsNullOrWhiteSpace(afterJson) ? "{}" : afterJson,
            CreatedAt = utcCreatedAt
        };
    }
}
