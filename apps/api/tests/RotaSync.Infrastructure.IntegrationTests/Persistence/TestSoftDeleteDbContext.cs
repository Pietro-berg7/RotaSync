using Microsoft.EntityFrameworkCore;
using RotaSync.Domain.Common.Entities;
using RotaSync.Infrastructure.Persistence.Context;

namespace RotaSync.Infrastructure.IntegrationTests.Persistence;

public sealed class SoftDeletableTestEntity : SoftDeletableEntity
{
    public string Name { get; set; } = string.Empty;
}

public sealed class NonSoftDeletableTestEntity : Entity
{
    public string Description { get; set; } = string.Empty;
}

public sealed class TestSoftDeleteDbContext : ApplicationDbContext
{
    public TestSoftDeleteDbContext(DbContextOptions<TestSoftDeleteDbContext> options) : base(options)
    {
    }

    public DbSet<SoftDeletableTestEntity> SoftDeletableItems => Set<SoftDeletableTestEntity>();
    public DbSet<NonSoftDeletableTestEntity> PlainItems => Set<NonSoftDeletableTestEntity>();
}
