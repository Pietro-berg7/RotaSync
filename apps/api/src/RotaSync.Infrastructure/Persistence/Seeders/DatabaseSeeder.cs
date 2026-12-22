namespace RotaSync.Infrastructure.Persistence.Seeders;

public sealed class DatabaseSeeder
{
    private readonly UserSeeder _userSeeder;
    private readonly CatalogSeeder _catalogSeeder;
    private readonly OrderSeeder _orderSeeder;

    public DatabaseSeeder(
        UserSeeder userSeeder,
        CatalogSeeder catalogSeeder,
        OrderSeeder orderSeeder)
    {
        _userSeeder = userSeeder;
        _catalogSeeder = catalogSeeder;
        _orderSeeder = orderSeeder;
    }

    public async Task SeedAsync(CancellationToken cancellationToken = default)
    {
        await _userSeeder.SeedAsync(cancellationToken);
        await _catalogSeeder.SeedAsync(cancellationToken);
        await _orderSeeder.SeedAsync(cancellationToken);
    }
}
