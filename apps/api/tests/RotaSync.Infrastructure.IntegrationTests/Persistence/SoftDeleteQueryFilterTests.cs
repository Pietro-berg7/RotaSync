using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using RotaSync.Infrastructure.IntegrationTests.Fixtures;
using RotaSync.Infrastructure.Persistence.Interceptors;

namespace RotaSync.Infrastructure.IntegrationTests.Persistence;

public class SoftDeleteQueryFilterTests : IClassFixture<PostgresContainerFixture>
{
    private readonly PostgresContainerFixture _fixture;

    public SoftDeleteQueryFilterTests(PostgresContainerFixture fixture)
    {
        _fixture = fixture;
    }

    [Fact]
    public async Task SoftDeleteFilter_ShouldOmitDeletedEntitiesByDefault_AndReturnAllWhenIgnored()
    {
        var options = new DbContextOptionsBuilder<TestSoftDeleteDbContext>()
            .UseNpgsql(_fixture.ConnectionString)
            .AddInterceptors(new AuditableEntityInterceptor())
            .Options;

        await using var setupDb = new TestSoftDeleteDbContext(options);
        await setupDb.Database.EnsureCreatedAsync();

        var active = new SoftDeletableTestEntity { Name = "Active item" };
        var deleted = new SoftDeletableTestEntity { Name = "Deleted item" };
        deleted.MarkAsDeleted(DateTime.UtcNow);
        var plain = new NonSoftDeletableTestEntity { Description = "Immutable record" };

        setupDb.SoftDeletableItems.AddRange(active, deleted);
        setupDb.PlainItems.Add(plain);
        await setupDb.SaveChangesAsync();

        await using var queryDb = new TestSoftDeleteDbContext(options);
        var visible = await queryDb.SoftDeletableItems.ToListAsync();
        var all = await queryDb.SoftDeletableItems.IgnoreQueryFilters().ToListAsync();
        var plainList = await queryDb.PlainItems.ToListAsync();

        visible.Should().ContainSingle(x => x.Id == active.Id);
        all.Should().HaveCount(2);
        all.Should().Contain(x => x.Id == deleted.Id && x.IsDeleted);
        plainList.Should().ContainSingle(x => x.Id == plain.Id);
    }
}
