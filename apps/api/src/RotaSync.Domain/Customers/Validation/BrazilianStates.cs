namespace RotaSync.Domain.Customers.Validation;

public static class BrazilianStates
{
    public static readonly IReadOnlySet<string> All = new HashSet<string>(StringComparer.Ordinal)
    {
        "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO",
        "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI",
        "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO"
    };

    public static string? Normalize(string? state)
    {
        return string.IsNullOrWhiteSpace(state)
            ? null
            : state.Trim().ToUpperInvariant();
    }

    public static bool IsValid(string? state)
    {
        var normalized = Normalize(state);
        return normalized is not null && All.Contains(normalized);
    }
}
