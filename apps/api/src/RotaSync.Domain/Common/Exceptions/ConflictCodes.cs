namespace RotaSync.Domain.Common.Exceptions;

public static class ConflictCodes
{
    public const string InsufficientStock = "INSUFFICIENT_STOCK";
    public const string InvalidOrderTransition = "INVALID_ORDER_TRANSITION";
    public const string OrderDeleted = "ORDER_DELETED";
    public const string VersionConflict = "VERSION_CONFLICT";
}
