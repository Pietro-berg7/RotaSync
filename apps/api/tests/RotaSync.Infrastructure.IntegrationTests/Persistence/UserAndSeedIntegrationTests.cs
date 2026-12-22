using FluentAssertions;
using Microsoft.EntityFrameworkCore;
using RotaSync.Domain.Users.Entities;
using RotaSync.Domain.Users.Enums;
using RotaSync.Infrastructure.Authentication.Passwords;
using RotaSync.Infrastructure.IntegrationTests.Fixtures;
using RotaSync.Infrastructure.Persistence.Context;
using RotaSync.Infrastructure.Persistence.Interceptors;
using RotaSync.Infrastructure.Persistence.Repositories;
using RotaSync.Infrastructure.Persistence.Seeders;

namespace RotaSync.Infrastructure.IntegrationTests.Persistence;

public class UserAndSeedIntegrationTests : IClassFixture<PostgresContainerFixture>
{
    private readonly PostgresContainerFixture _fixture;

    public UserAndSeedIntegrationTests(PostgresContainerFixture fixture)
    {
        _fixture = fixture;
    }

    private ApplicationDbContext CreateDbContext()
    {
        var options = new DbContextOptionsBuilder<ApplicationDbContext>()
            .UseNpgsql(_fixture.ConnectionString)
            .AddInterceptors(new AuditableEntityInterceptor())
            .Options;

        return new ApplicationDbContext(options);
    }

    [Fact]
    public async Task DatabaseSeeder_ShouldBeIdempotent_WhenExecutedTwice()
    {
        await using var dbContext = CreateDbContext();
        await dbContext.Database.EnsureCreatedAsync();

        var seeder = new DatabaseSeeder(
            new UserSeeder(dbContext, new PasswordHasher()),
            new CatalogSeeder(dbContext),
            new OrderSeeder(dbContext, TimeProvider.System));

        await seeder.SeedAsync();
        await seeder.SeedAsync();

        var users = await dbContext.Users
            .IgnoreQueryFilters()
            .Where(user => user.Email == "admin@rotasync.dev" || user.Email == "seller@rotasync.dev")
            .ToListAsync();

        users.Should().HaveCount(2);
        users.Should().ContainSingle(user => user.Email == "admin@rotasync.dev" && user.Role == UserRole.Admin);
        users.Should().ContainSingle(user => user.Email == "seller@rotasync.dev" && user.Role == UserRole.Seller);
    }

    [Fact]
    public async Task UserEmailUniqueIndex_ShouldRejectActiveDuplicate_AndAllowReinsertAfterSoftDelete()
    {
        var email = $"partial-unique-{Guid.NewGuid():N}@rotasync.dev";

        await using (var setupDb = CreateDbContext())
        {
            await setupDb.Database.EnsureCreatedAsync();

            var firstUser = User.Create("First User", email, "hashed-password", UserRole.Seller);
            await setupDb.Users.AddAsync(firstUser);
            await setupDb.SaveChangesAsync();
        }

        await using (var duplicateDb = CreateDbContext())
        {
            var duplicateUser = User.Create("Duplicate User", email, "hashed-password", UserRole.Seller);
            await duplicateDb.Users.AddAsync(duplicateUser);

            var act = () => duplicateDb.SaveChangesAsync();
            await act.Should().ThrowAsync<DbUpdateException>();
        }

        await using (var softDeleteDb = CreateDbContext())
        {
            var existing = await softDeleteDb.Users.SingleAsync(user => user.Email == email);
            existing.MarkAsDeleted(DateTime.UtcNow);
            await softDeleteDb.SaveChangesAsync();
        }

        await using (var reinsertDb = CreateDbContext())
        {
            var reinsertedUser = User.Create("Reinserted User", email, "hashed-password", UserRole.Seller);
            await reinsertDb.Users.AddAsync(reinsertedUser);
            await reinsertDb.SaveChangesAsync();

            var activeUsers = await reinsertDb.Users.Where(user => user.Email == email).ToListAsync();
            activeUsers.Should().ContainSingle().Which.Id.Should().Be(reinsertedUser.Id);
        }
    }

    [Fact]
    public async Task RevokeFamilyAsync_ShouldRevokeOnlyTargetFamily_AndPreserveOtherFamily()
    {
        var now = new DateTime(2026, 12, 22, 12, 0, 0, DateTimeKind.Utc);
        var familyA = Guid.NewGuid();
        var familyB = Guid.NewGuid();
        var hashA1 = $"a1{Guid.NewGuid():N}{Guid.NewGuid():N}"[..64];
        var hashA2 = $"a2{Guid.NewGuid():N}{Guid.NewGuid():N}"[..64];
        var hashB1 = $"b1{Guid.NewGuid():N}{Guid.NewGuid():N}"[..64];

        await using (var setupDb = CreateDbContext())
        {
            await setupDb.Database.EnsureCreatedAsync();

            var user = User.Create("Family Test User", $"family-{Guid.NewGuid():N}@rotasync.dev", "hashed-password", UserRole.Seller);
            await setupDb.Users.AddAsync(user);
            await setupDb.SaveChangesAsync();

            var tokenA1 = RefreshToken.Create(user.Id, familyA, hashA1, now, now.AddDays(7), "Device A");
            var tokenA2 = RefreshToken.Create(user.Id, familyA, hashA2, now, now.AddDays(7), "Device A");
            var tokenB1 = RefreshToken.Create(user.Id, familyB, hashB1, now, now.AddDays(7), "Device B");

            await setupDb.RefreshTokens.AddRangeAsync(tokenA1, tokenA2, tokenB1);
            await setupDb.SaveChangesAsync();
        }

        var revokedAt = now.AddMinutes(30);

        await using (var revokeDb = CreateDbContext())
        {
            var repository = new RefreshTokenRepository(revokeDb);
            await repository.RevokeFamilyAsync(familyA, revokedAt);
            await revokeDb.SaveChangesAsync();
        }

        await using (var verifyDb = CreateDbContext())
        {
            var familyATokens = await verifyDb.RefreshTokens
                .Where(token => token.FamilyId == familyA)
                .ToListAsync();

            var familyBToken = await verifyDb.RefreshTokens
                .SingleAsync(token => token.FamilyId == familyB);

            familyATokens.Should().HaveCount(2);
            familyATokens.Should().OnlyContain(token => token.IsRevoked && token.RevokedAt == revokedAt);
            familyBToken.IsRevoked.Should().BeFalse();
            familyBToken.RevokedAt.Should().BeNull();
        }
    }
}
