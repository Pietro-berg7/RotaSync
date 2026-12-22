namespace RotaSync.Domain.Common.Entities;

public abstract class SoftDeletableEntity : AuditableEntity
{
    public bool IsDeleted { get; protected set; }

    public void MarkAsDeleted(DateTime utcNow)
    {
        IsDeleted = true;
        UpdatedAt = utcNow;
    }
}
