namespace RotaSync.Domain.Common.Entities;

public abstract class AuditableEntity : Entity
{
    public DateTime CreatedAt { get; protected set; }
    public DateTime UpdatedAt { get; protected set; }

    public void SetAuditTimestamps(DateTime utcNow, bool isNew)
    {
        if (isNew)
        {
            CreatedAt = utcNow;
        }

        UpdatedAt = utcNow;
    }
}
