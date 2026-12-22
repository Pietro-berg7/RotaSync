namespace RotaSync.Infrastructure.Persistence.Seeders;

public sealed class DatabaseSeeder
{
    private readonly UserSeeder _userSeeder;
    private readonly CatalogSeeder _catalogSeeder;

    public DatabaseSeeder(UserSeeder userSeeder, CatalogSeeder catalogSeeder)
    {
        _userSeeder = userSeeder;
        _catalogSeeder = catalogSeeder;
    }

    public async Task SeedAsync(CancellationToken cancellationToken = default)
    {
        await _userSeeder.SeedAsync(cancellationToken);
        await _catalogSeeder.SeedAsync(cancellationToken);
    }
}
