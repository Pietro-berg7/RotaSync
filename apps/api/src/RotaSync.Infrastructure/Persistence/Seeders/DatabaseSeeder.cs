namespace RotaSync.Infrastructure.Persistence.Seeders;

public sealed class DatabaseSeeder
{
    private readonly UserSeeder _userSeeder;

    public DatabaseSeeder(UserSeeder userSeeder)
    {
        _userSeeder = userSeeder;
    }

    public Task SeedAsync(CancellationToken cancellationToken = default)
    {
        return _userSeeder.SeedAsync(cancellationToken);
    }
}
