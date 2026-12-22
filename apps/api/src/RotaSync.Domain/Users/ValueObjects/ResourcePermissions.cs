namespace RotaSync.Domain.Users.ValueObjects;

public sealed record ResourcePermissions(bool Read, bool Create, bool Update, bool Delete)
{
    public bool Allows(string action) => action?.ToLowerInvariant() switch
    {
        "read" => Read,
        "create" => Create,
        "update" => Update,
        "delete" => Delete,
        _ => false
    };
}
