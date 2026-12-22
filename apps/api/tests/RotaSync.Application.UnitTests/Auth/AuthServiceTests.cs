using FluentAssertions;
using FluentValidation;
using Moq;
using RotaSync.Application.Common.Abstractions.Authentication;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Application.Features.Auth;
using RotaSync.Application.Features.Auth.DTOs;
using RotaSync.Application.Features.Auth.Validators;
using RotaSync.Application.Features.Users.DTOs;
using RotaSync.Application.UnitTests.Common;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Users.Entities;
using RotaSync.Domain.Users.Enums;
using RotaSync.Domain.Users.ValueObjects;

namespace RotaSync.Application.UnitTests.Auth;

public class AuthServiceTests
{
    private const string GenericLoginError = "Invalid email or password.";
    private const string GenericRefreshError = "Invalid or expired refresh token.";

    private readonly Mock<IUserRepository> _userRepository = new();
    private readonly Mock<IRefreshTokenRepository> _refreshTokenRepository = new();
    private readonly Mock<IUnitOfWork> _unitOfWork = new();
    private readonly Mock<IPasswordHasher> _passwordHasher = new();
    private readonly Mock<IJwtTokenService> _jwtTokenService = new();
    private readonly Mock<ICurrentUser> _currentUser = new();
    private readonly MutableTimeProvider _clock = new(new DateTimeOffset(2026, 12, 22, 12, 0, 0, TimeSpan.Zero));
    private readonly AuthService _sut;

    public AuthServiceTests()
    {
        _unitOfWork
            .Setup(x => x.ExecuteInTransactionAsync(
                It.IsAny<Func<CancellationToken, Task<(AuthResponse? Response, bool Unauthorized)>>>(),
                It.IsAny<CancellationToken>()))
            .Returns<Func<CancellationToken, Task<(AuthResponse? Response, bool Unauthorized)>>, CancellationToken>(
                (operation, ct) => operation(ct));

        _jwtTokenService
            .Setup(x => x.GenerateAccessToken(It.IsAny<User>(), out It.Ref<int>.IsAny))
            .Returns((User _, out int expiresIn) =>
            {
                expiresIn = 900;
                return "access-token";
            });

        _sut = new AuthService(
            _userRepository.Object,
            _refreshTokenRepository.Object,
            _unitOfWork.Object,
            _passwordHasher.Object,
            _jwtTokenService.Object,
            _currentUser.Object,
            _clock,
            new LoginRequestValidator(),
            new RefreshTokenRequestValidator(),
            new LogoutRequestValidator());
    }

    [Fact]
    public async Task LoginAsync_ShouldReturnTokensAndPersistHashedRefreshToken_WhenCredentialsAreValid()
    {
        var user = User.Create("Admin User", "admin@rotasync.dev", "bcrypt-hash", UserRole.Admin);
        RefreshToken? persistedToken = null;

        _userRepository.Setup(x => x.GetByEmailAsync("admin@rotasync.dev", It.IsAny<CancellationToken>())).ReturnsAsync(user);
        _passwordHasher.Setup(x => x.Verify("Admin@123", "bcrypt-hash")).Returns(true);
        _jwtTokenService.Setup(x => x.GenerateRefreshToken()).Returns("raw-refresh-token");
        _jwtTokenService.Setup(x => x.HashToken("raw-refresh-token")).Returns("hashed-refresh-token");
        _refreshTokenRepository
            .Setup(x => x.AddAsync(It.IsAny<RefreshToken>(), It.IsAny<CancellationToken>()))
            .Callback<RefreshToken, CancellationToken>((token, _) => persistedToken = token)
            .Returns(Task.CompletedTask);

        var response = await _sut.LoginAsync(new LoginRequest("  ADMIN@RotaSync.dev  ", "Admin@123", "Web Chrome"));

        response.Should().BeEquivalentTo(new
        {
            AccessToken = "access-token",
            RefreshToken = "raw-refresh-token",
            ExpiresIn = 900,
            User = new UserIdentityDto(
                user.Id,
                user.Name,
                user.Email,
                "Admin",
                UserPermissionsDto.FromDomain(UserPermissions.FullAccess()))
        });
        persistedToken.Should().NotBeNull();
        persistedToken!.UserId.Should().Be(user.Id);
        persistedToken.FamilyId.Should().NotBeEmpty();
        persistedToken.TokenHash.Should().Be("hashed-refresh-token");
        persistedToken.CreatedAt.Should().Be(_clock.GetUtcNow().UtcDateTime);
        persistedToken.ExpiresAt.Should().Be(_clock.GetUtcNow().UtcDateTime.AddDays(7));
        persistedToken.DeviceName.Should().Be("Web Chrome");
        _unitOfWork.Verify(x => x.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task LoginAsync_ShouldThrowSameGenericUnauthorizedException_ForUnknownEmailWrongPasswordAndInactiveUser()
    {
        var activeUser = User.Create("Seller", "seller@rotasync.dev", "hash", UserRole.Seller);
        var inactiveUser = User.Create("Inactive", "inactive@rotasync.dev", "hash", UserRole.Seller);
        inactiveUser.Deactivate();

        _userRepository.Setup(x => x.GetByEmailAsync("missing@rotasync.dev", It.IsAny<CancellationToken>())).ReturnsAsync((User?)null);
        _userRepository.Setup(x => x.GetByEmailAsync("seller@rotasync.dev", It.IsAny<CancellationToken>())).ReturnsAsync(activeUser);
        _userRepository.Setup(x => x.GetByEmailAsync("inactive@rotasync.dev", It.IsAny<CancellationToken>())).ReturnsAsync(inactiveUser);
        _passwordHasher.Setup(x => x.Verify("wrong", "hash")).Returns(false);
        _passwordHasher.Setup(x => x.Verify("Seller@123", "hash")).Returns(true);

        var missingAct = () => _sut.LoginAsync(new LoginRequest("missing@rotasync.dev", "Any@123"));
        var wrongPasswordAct = () => _sut.LoginAsync(new LoginRequest("seller@rotasync.dev", "wrong"));
        var inactiveAct = () => _sut.LoginAsync(new LoginRequest("inactive@rotasync.dev", "Seller@123"));

        await missingAct.Should().ThrowAsync<UnauthorizedException>().WithMessage(GenericLoginError);
        await wrongPasswordAct.Should().ThrowAsync<UnauthorizedException>().WithMessage(GenericLoginError);
        await inactiveAct.Should().ThrowAsync<UnauthorizedException>().WithMessage(GenericLoginError);
    }

    [Theory]
    [InlineData("not-an-email", "Admin@123")]
    [InlineData("", "Admin@123")]
    [InlineData("admin@rotasync.dev", "")]
    public async Task LoginAsync_ShouldThrowValidationException_WhenRequestIsInvalid(string email, string password)
    {
        var act = () => _sut.LoginAsync(new LoginRequest(email, password));

        await act.Should().ThrowAsync<ValidationException>();
        _userRepository.Verify(x => x.GetByEmailAsync(It.IsAny<string>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task RefreshAsync_ShouldRotateTokenAtomicallyPreservingFamilyIdAndSettingReplacedByTokenHash()
    {
        var user = User.Create("Seller", "seller@rotasync.dev", "hash", UserRole.Seller);
        var familyId = Guid.NewGuid();
        var now = _clock.GetUtcNow().UtcDateTime;
        var existingToken = RefreshToken.Create(user.Id, familyId, "old-hash", now.AddHours(-1), now.AddDays(6), "Android");
        RefreshToken? nextToken = null;

        _jwtTokenService.Setup(x => x.HashToken("old-raw")).Returns("old-hash");
        _jwtTokenService.Setup(x => x.GenerateRefreshToken()).Returns("new-raw");
        _jwtTokenService.Setup(x => x.HashToken("new-raw")).Returns("new-hash");
        _refreshTokenRepository.Setup(x => x.GetByTokenHashForUpdateAsync("old-hash", It.IsAny<CancellationToken>())).ReturnsAsync(existingToken);
        _userRepository.Setup(x => x.GetByIdAsync(user.Id, It.IsAny<CancellationToken>())).ReturnsAsync(user);
        _refreshTokenRepository
            .Setup(x => x.AddAsync(It.IsAny<RefreshToken>(), It.IsAny<CancellationToken>()))
            .Callback<RefreshToken, CancellationToken>((token, _) => nextToken = token)
            .Returns(Task.CompletedTask);

        var response = await _sut.RefreshAsync(new RefreshTokenRequest("old-raw"));

        response.RefreshToken.Should().Be("new-raw");
        response.ExpiresIn.Should().Be(900);
        existingToken.IsRevoked.Should().BeTrue();
        existingToken.RevokedAt.Should().Be(now);
        existingToken.ReplacedByTokenHash.Should().Be("new-hash");
        nextToken.Should().NotBeNull();
        nextToken!.FamilyId.Should().Be(familyId);
        nextToken.TokenHash.Should().Be("new-hash");
        nextToken.DeviceName.Should().Be("Android");
        nextToken.ExpiresAt.Should().Be(now.AddDays(7));
        _unitOfWork.Verify(
            x => x.ExecuteInTransactionAsync(
                It.IsAny<Func<CancellationToken, Task<(AuthResponse? Response, bool Unauthorized)>>>(),
                It.IsAny<CancellationToken>()),
            Times.Once);
    }

    [Fact]
    public async Task RefreshAsync_ShouldRevokeEntireFamilyAndThrow_WhenReusingRevokedToken()
    {
        var compromisedFamilyId = Guid.NewGuid();
        var now = _clock.GetUtcNow().UtcDateTime;
        var revokedToken = RefreshToken.Create(Guid.NewGuid(), compromisedFamilyId, "reused-hash", now.AddHours(-2), now.AddDays(6));
        revokedToken.Revoke(now.AddHours(-1), "successor-hash");

        var transactionReturnedUnauthorized = false;
        _unitOfWork
            .Setup(x => x.ExecuteInTransactionAsync(
                It.IsAny<Func<CancellationToken, Task<(AuthResponse? Response, bool Unauthorized)>>>(),
                It.IsAny<CancellationToken>()))
            .Returns<Func<CancellationToken, Task<(AuthResponse? Response, bool Unauthorized)>>, CancellationToken>(
                async (operation, ct) =>
                {
                    var txResult = await operation(ct);
                    transactionReturnedUnauthorized = txResult.Unauthorized && txResult.Response is null;
                    return txResult;
                });

        _jwtTokenService.Setup(x => x.HashToken("reused-raw")).Returns("reused-hash");
        _refreshTokenRepository.Setup(x => x.GetByTokenHashForUpdateAsync("reused-hash", It.IsAny<CancellationToken>())).ReturnsAsync(revokedToken);

        var act = () => _sut.RefreshAsync(new RefreshTokenRequest("reused-raw"));

        await act.Should().ThrowAsync<UnauthorizedException>().WithMessage(GenericRefreshError);
        transactionReturnedUnauthorized.Should().BeTrue();
        _refreshTokenRepository.Verify(x => x.RevokeFamilyAsync(compromisedFamilyId, now, It.IsAny<CancellationToken>()), Times.Once);
        _unitOfWork.Verify(x => x.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task RefreshAsync_ShouldThrowUnauthorized_WhenTokenIsExpired()
    {
        var createdAt = _clock.GetUtcNow().UtcDateTime;
        var existingToken = RefreshToken.Create(Guid.NewGuid(), Guid.NewGuid(), "expired-hash", createdAt, createdAt.AddDays(7));
        _jwtTokenService.Setup(x => x.HashToken("expired-raw")).Returns("expired-hash");
        _refreshTokenRepository.Setup(x => x.GetByTokenHashForUpdateAsync("expired-hash", It.IsAny<CancellationToken>())).ReturnsAsync(existingToken);

        _clock.Advance(TimeSpan.FromDays(8));

        var act = () => _sut.RefreshAsync(new RefreshTokenRequest("expired-raw"));

        await act.Should().ThrowAsync<UnauthorizedException>().WithMessage(GenericRefreshError);
    }

    [Fact]
    public async Task RefreshAsync_ShouldRevokeFamilyAndThrow_WhenUserIsInactive()
    {
        var user = User.Create("Seller", "seller@rotasync.dev", "hash", UserRole.Seller);
        user.Deactivate();
        var familyId = Guid.NewGuid();
        var now = _clock.GetUtcNow().UtcDateTime;
        var existingToken = RefreshToken.Create(user.Id, familyId, "active-hash", now.AddHours(-1), now.AddDays(6));

        var transactionReturnedUnauthorized = false;
        _unitOfWork
            .Setup(x => x.ExecuteInTransactionAsync(
                It.IsAny<Func<CancellationToken, Task<(AuthResponse? Response, bool Unauthorized)>>>(),
                It.IsAny<CancellationToken>()))
            .Returns<Func<CancellationToken, Task<(AuthResponse? Response, bool Unauthorized)>>, CancellationToken>(
                async (operation, ct) =>
                {
                    var txResult = await operation(ct);
                    transactionReturnedUnauthorized = txResult.Unauthorized && txResult.Response is null;
                    return txResult;
                });

        _jwtTokenService.Setup(x => x.HashToken("active-raw")).Returns("active-hash");
        _refreshTokenRepository.Setup(x => x.GetByTokenHashForUpdateAsync("active-hash", It.IsAny<CancellationToken>())).ReturnsAsync(existingToken);
        _userRepository.Setup(x => x.GetByIdAsync(user.Id, It.IsAny<CancellationToken>())).ReturnsAsync(user);

        var act = () => _sut.RefreshAsync(new RefreshTokenRequest("active-raw"));

        await act.Should().ThrowAsync<UnauthorizedException>().WithMessage(GenericRefreshError);
        transactionReturnedUnauthorized.Should().BeTrue();
        _refreshTokenRepository.Verify(x => x.RevokeFamilyAsync(familyId, now, It.IsAny<CancellationToken>()), Times.Once);
        _unitOfWork.Verify(x => x.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task LogoutAsync_ShouldRevokeActiveToken_AndBeIdempotentWhenMissing()
    {
        var now = _clock.GetUtcNow().UtcDateTime;
        var activeToken = RefreshToken.Create(Guid.NewGuid(), Guid.NewGuid(), "active-hash", now.AddHours(-1), now.AddDays(6));

        _jwtTokenService.Setup(x => x.HashToken("active-raw")).Returns("active-hash");
        _jwtTokenService.Setup(x => x.HashToken("missing-raw")).Returns("missing-hash");
        _refreshTokenRepository.Setup(x => x.GetByTokenHashAsync("active-hash", It.IsAny<CancellationToken>())).ReturnsAsync(activeToken);
        _refreshTokenRepository.Setup(x => x.GetByTokenHashAsync("missing-hash", It.IsAny<CancellationToken>())).ReturnsAsync((RefreshToken?)null);

        await _sut.LogoutAsync(new LogoutRequest("active-raw"));
        await _sut.LogoutAsync(new LogoutRequest("missing-raw"));

        activeToken.IsRevoked.Should().BeTrue();
        activeToken.RevokedAt.Should().Be(now);
        _unitOfWork.Verify(x => x.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task GetCurrentUserAsync_ShouldReturnIdentity_WhenAuthenticatedAndActive()
    {
        var user = User.Create("Admin", "admin@rotasync.dev", "hash", UserRole.Admin);
        _currentUser.Setup(x => x.IsAuthenticated).Returns(true);
        _currentUser.Setup(x => x.UserId).Returns(user.Id);
        _userRepository.Setup(x => x.GetByIdAsync(user.Id, It.IsAny<CancellationToken>())).ReturnsAsync(user);

        var identity = await _sut.GetCurrentUserAsync();

        identity.Should().BeEquivalentTo(new UserIdentityDto(
            user.Id,
            user.Name,
            user.Email,
            "Admin",
            UserPermissionsDto.FromDomain(UserPermissions.FullAccess())));
    }

    [Fact]
    public async Task GetCurrentUserAsync_ShouldThrowUnauthorized_WhenUnauthenticatedOrInactive()
    {
        _currentUser.Setup(x => x.IsAuthenticated).Returns(false);

        var unauthAct = () => _sut.GetCurrentUserAsync();
        await unauthAct.Should().ThrowAsync<UnauthorizedException>();

        var inactiveUser = User.Create("Seller", "seller@rotasync.dev", "hash", UserRole.Seller);
        inactiveUser.Deactivate();
        _currentUser.Setup(x => x.IsAuthenticated).Returns(true);
        _currentUser.Setup(x => x.UserId).Returns(inactiveUser.Id);
        _userRepository.Setup(x => x.GetByIdAsync(inactiveUser.Id, It.IsAny<CancellationToken>())).ReturnsAsync(inactiveUser);

        var inactiveAct = () => _sut.GetCurrentUserAsync();
        await inactiveAct.Should().ThrowAsync<UnauthorizedException>();
    }

    [Fact]
    public void Validators_ShouldRejectEmptyRefreshTokenAndTooLongDeviceName()
    {
        new RefreshTokenRequestValidator().Validate(new RefreshTokenRequest("")).IsValid.Should().BeFalse();
        new LogoutRequestValidator().Validate(new LogoutRequest("   ")).IsValid.Should().BeFalse();
        new LoginRequestValidator().Validate(new LoginRequest("admin@rotasync.dev", "Admin@123", new string('a', 121))).IsValid.Should().BeFalse();
    }
}
