using FluentAssertions;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Users.Entities;
using RotaSync.Domain.Users.Enums;

namespace RotaSync.Domain.UnitTests.Users;

public class UserAndRefreshTokenTests
{
    [Fact]
    public void UnauthorizedException_ShouldInheritFromDomainExceptionAndPreserveMessage()
    {
        var exception = new UnauthorizedException("Invalid credentials.");

        exception.Should().BeAssignableTo<DomainException>()
            .Which.Message.Should().Be("Invalid credentials.");
    }

    [Fact]
    public void UserCreate_ShouldNormalizeEmailTrimNameAndDefaultToActive()
    {
        var user = User.Create("  Alice Seller  ", "  Alice@RotaSync.DEV  ", "hashed-password", UserRole.Seller);

        user.Id.Should().NotBeEmpty();
        user.Name.Should().Be("Alice Seller");
        user.Email.Should().Be("alice@rotasync.dev");
        user.PasswordHash.Should().Be("hashed-password");
        user.Role.Should().Be(UserRole.Seller);
        user.IsActive.Should().BeTrue("new users start active");
        user.IsDeleted.Should().BeFalse("new users are not soft-deleted");
    }

    [Theory]
    [InlineData("", "user@rotasync.dev", "hash")]
    [InlineData("   ", "user@rotasync.dev", "hash")]
    [InlineData("User", "", "hash")]
    [InlineData("User", "user@rotasync.dev", "")]
    public void UserCreate_ShouldThrow_WhenRequiredArgumentsAreMissing(string name, string email, string passwordHash)
    {
        var act = () => User.Create(name, email, passwordHash, UserRole.Admin);

        act.Should().Throw<ArgumentException>();
    }

    [Fact]
    public void UserDeactivateAndActivate_ShouldToggleIsActive()
    {
        var user = User.Create("Admin", "admin@rotasync.dev", "hash", UserRole.Admin);

        user.Deactivate();
        user.IsActive.Should().BeFalse();

        user.Activate();
        user.IsActive.Should().BeTrue();
    }

    [Fact]
    public void RefreshTokenCreate_ShouldInitializeFieldsAndTrimDeviceName()
    {
        var userId = Guid.NewGuid();
        var familyId = Guid.NewGuid();
        var createdAt = new DateTime(2026, 12, 22, 10, 0, 0, DateTimeKind.Utc);
        var expiresAt = createdAt.AddDays(7);

        var token = RefreshToken.Create(userId, familyId, "sha256-hash", createdAt, expiresAt, "  Pixel 9  ");

        token.Id.Should().NotBeEmpty();
        token.UserId.Should().Be(userId);
        token.FamilyId.Should().Be(familyId);
        token.TokenHash.Should().Be("sha256-hash");
        token.CreatedAt.Should().Be(createdAt);
        token.ExpiresAt.Should().Be(expiresAt);
        token.DeviceName.Should().Be("Pixel 9");
        token.RevokedAt.Should().BeNull();
        token.ReplacedByTokenHash.Should().BeNull();
        token.IsRevoked.Should().BeFalse();
    }

    [Fact]
    public void RefreshTokenIsExpired_ShouldCompareAgainstUtcNow()
    {
        var createdAt = new DateTime(2026, 12, 22, 10, 0, 0, DateTimeKind.Utc);
        var expiresAt = createdAt.AddDays(7);
        var token = RefreshToken.Create(Guid.NewGuid(), Guid.NewGuid(), "hash", createdAt, expiresAt);

        token.IsExpired(expiresAt.AddTicks(-1)).Should().BeFalse();
        token.IsExpired(expiresAt).Should().BeTrue();
        token.IsExpired(expiresAt.AddSeconds(1)).Should().BeTrue();
    }

    [Fact]
    public void RefreshTokenRevoke_ShouldSetRevokedAtAndReplacedByTokenHashOnlyOnce()
    {
        var createdAt = new DateTime(2026, 12, 22, 10, 0, 0, DateTimeKind.Utc);
        var token = RefreshToken.Create(Guid.NewGuid(), Guid.NewGuid(), "old-hash", createdAt, createdAt.AddDays(7));
        var firstRevokedAt = createdAt.AddHours(1);
        var secondRevokedAt = createdAt.AddHours(2);

        token.Revoke(firstRevokedAt, "new-hash");
        token.Revoke(secondRevokedAt, "another-hash");

        token.IsRevoked.Should().BeTrue();
        token.RevokedAt.Should().Be(firstRevokedAt);
        token.ReplacedByTokenHash.Should().Be("new-hash");
    }

    [Fact]
    public void RefreshTokenCreate_ShouldThrow_WhenInvariantsAreViolated()
    {
        var now = new DateTime(2026, 12, 22, 10, 0, 0, DateTimeKind.Utc);

        var emptyUserAct = () => RefreshToken.Create(Guid.Empty, Guid.NewGuid(), "hash", now, now.AddDays(1));
        var emptyFamilyAct = () => RefreshToken.Create(Guid.NewGuid(), Guid.Empty, "hash", now, now.AddDays(1));
        var emptyHashAct = () => RefreshToken.Create(Guid.NewGuid(), Guid.NewGuid(), " ", now, now.AddDays(1));
        var badExpiryAct = () => RefreshToken.Create(Guid.NewGuid(), Guid.NewGuid(), "hash", now, now);

        emptyUserAct.Should().Throw<ArgumentException>();
        emptyFamilyAct.Should().Throw<ArgumentException>();
        emptyHashAct.Should().Throw<ArgumentException>();
        badExpiryAct.Should().Throw<ArgumentException>();
    }
}
