using FluentAssertions;
using FluentValidation;
using Moq;
using RotaSync.Application.Common.Abstractions.Authentication;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Application.Features.Sellers;
using RotaSync.Application.Features.Sellers.DTOs;
using RotaSync.Application.Features.Sellers.Validators;
using RotaSync.Application.Features.Users.DTOs;
using RotaSync.Application.UnitTests.Common;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Users.Entities;
using RotaSync.Domain.Users.Enums;
using RotaSync.Domain.Users.ValueObjects;

namespace RotaSync.Application.UnitTests.Sellers;

public class SellerValidatorAndServiceTests
{
    private readonly Mock<IUserRepository> _userRepository = new();
    private readonly Mock<IRefreshTokenRepository> _refreshTokenRepository = new();
    private readonly Mock<IUnitOfWork> _unitOfWork = new();
    private readonly Mock<IPasswordHasher> _passwordHasher = new();
    private readonly MutableTimeProvider _timeProvider = new(new DateTimeOffset(2026, 12, 22, 10, 0, 0, TimeSpan.Zero));
    private readonly CreateSellerRequestValidator _createValidator = new();
    private readonly UpdateSellerRequestValidator _updateValidator = new();
    private readonly SellerQueryValidator _queryValidator = new();
    private readonly SellerService _sut;

    public SellerValidatorAndServiceTests()
    {
        _sut = new SellerService(
            _userRepository.Object,
            _refreshTokenRepository.Object,
            _unitOfWork.Object,
            _passwordHasher.Object,
            _timeProvider,
            _createValidator,
            _updateValidator);
    }

    [Fact]
    public void CreateValidator_ShouldRejectInvalidFields()
    {
        var request = new CreateSellerRequest(
            new string('A', 121),
            "not-an-email",
            "123");

        var result = _createValidator.Validate(request);

        result.IsValid.Should().BeFalse();
        result.Errors.Select(e => e.PropertyName).Should().Contain(["Name", "Email", "Password"]);
    }

    [Fact]
    public void UpdateValidator_ShouldAllowEmptyPasswordAndRejectShortPassword()
    {
        var validWithoutPassword = new UpdateSellerRequest("Vendedor", "seller@rotasync.dev", true, null);
        var validWithWhitespacePassword = new UpdateSellerRequest("Vendedor", "seller@rotasync.dev", true, "   ");
        var invalidShortPassword = new UpdateSellerRequest("Vendedor", "seller@rotasync.dev", true, "12345");
        var invalidOversizedPassword = new UpdateSellerRequest("Vendedor", "seller@rotasync.dev", true, new string('x', 101));

        _updateValidator.Validate(validWithoutPassword).IsValid.Should().BeTrue();
        _updateValidator.Validate(validWithWhitespacePassword).IsValid.Should().BeTrue();
        _updateValidator.Validate(invalidShortPassword).IsValid.Should().BeFalse();
        _updateValidator.Validate(invalidOversizedPassword).IsValid.Should().BeFalse();
    }

    [Theory]
    [InlineData(0, 20)]
    [InlineData(1, 0)]
    [InlineData(1, 101)]
    public void QueryValidator_ShouldRejectInvalidPagination(int page, int pageSize)
    {
        var result = _queryValidator.Validate(new SellerQuery(null, null, page, pageSize));

        result.IsValid.Should().BeFalse();
    }

    [Fact]
    public async Task CreateAsync_ShouldNormalizeEmailHashPasswordAndPersistAsSeller()
    {
        var request = new CreateSellerRequest("  Maria Silva  ", "  Maria@RotaSync.DEV ", "Seller@123");
        _userRepository.Setup(r => r.ExistsByEmailAsync("maria@rotasync.dev", null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        _passwordHasher.Setup(h => h.Hash("Seller@123"))
            .Returns("hashed-password");

        var result = await _sut.CreateAsync(request);

        result.Name.Should().Be("Maria Silva");
        result.Email.Should().Be("maria@rotasync.dev");
        result.IsActive.Should().BeTrue();
        _userRepository.Verify(r => r.AddAsync(
            It.Is<User>(u =>
                u.Name == "Maria Silva" &&
                u.Email == "maria@rotasync.dev" &&
                u.PasswordHash == "hashed-password" &&
                u.Role == UserRole.Seller &&
                u.IsActive),
            It.IsAny<CancellationToken>()), Times.Once);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task CreateAsync_WhenEmailAlreadyExists_ShouldThrowConflictException()
    {
        var request = new CreateSellerRequest("Maria Silva", "maria@rotasync.dev", "Seller@123");
        _userRepository.Setup(r => r.ExistsByEmailAsync("maria@rotasync.dev", null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        var act = () => _sut.CreateAsync(request);

        await act.Should().ThrowAsync<ConflictException>();
        _userRepository.Verify(r => r.AddAsync(It.IsAny<User>(), It.IsAny<CancellationToken>()), Times.Never);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task CreateAsync_WithInvalidRequest_ShouldThrowValidationException()
    {
        var request = new CreateSellerRequest("", "invalid", "123");

        var act = () => _sut.CreateAsync(request);

        await act.Should().ThrowAsync<ValidationException>();
    }

    [Fact]
    public async Task UpdateAsync_ProfileOnly_ShouldKeepPasswordHashAndNotRevokeTokens()
    {
        var seller = User.Create("Antigo Nome", "antigo@rotasync.dev", "original-hash", UserRole.Seller);
        var request = new UpdateSellerRequest("  Novo Nome  ", "  Novo@RotaSync.DEV ", true, null);
        _userRepository.Setup(r => r.GetSellerByIdAsync(seller.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(seller);
        _userRepository.Setup(r => r.ExistsByEmailAsync("novo@rotasync.dev", seller.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        var result = await _sut.UpdateAsync(seller.Id, request);

        result.Name.Should().Be("Novo Nome");
        result.Email.Should().Be("novo@rotasync.dev");
        result.IsActive.Should().BeTrue();
        seller.PasswordHash.Should().Be("original-hash");
        _passwordHasher.Verify(h => h.Hash(It.IsAny<string>()), Times.Never);
        _refreshTokenRepository.Verify(r => r.RevokeAllByUserIdAsync(It.IsAny<Guid>(), It.IsAny<DateTime>(), It.IsAny<CancellationToken>()), Times.Never);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task UpdateAsync_WithNewPassword_ShouldUpdatePasswordHash()
    {
        var seller = User.Create("Vendedor", "seller@rotasync.dev", "old-hash", UserRole.Seller);
        var request = new UpdateSellerRequest("Vendedor", "seller@rotasync.dev", true, "NewPass@123");
        _userRepository.Setup(r => r.GetSellerByIdAsync(seller.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(seller);
        _userRepository.Setup(r => r.ExistsByEmailAsync("seller@rotasync.dev", seller.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);
        _passwordHasher.Setup(h => h.Hash("NewPass@123"))
            .Returns("new-hash");

        await _sut.UpdateAsync(seller.Id, request);

        seller.PasswordHash.Should().Be("new-hash");
        _passwordHasher.Verify(h => h.Hash("NewPass@123"), Times.Once);
        _refreshTokenRepository.Verify(r => r.RevokeAllByUserIdAsync(It.IsAny<Guid>(), It.IsAny<DateTime>(), It.IsAny<CancellationToken>()), Times.Never);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task UpdateAsync_WhenDeactivating_ShouldRevokeAllRefreshTokens()
    {
        var seller = User.Create("Vendedor", "seller@rotasync.dev", "hash", UserRole.Seller);
        var request = new UpdateSellerRequest("Vendedor", "seller@rotasync.dev", false, null);
        _userRepository.Setup(r => r.GetSellerByIdAsync(seller.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(seller);
        _userRepository.Setup(r => r.ExistsByEmailAsync("seller@rotasync.dev", seller.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        var result = await _sut.UpdateAsync(seller.Id, request);

        result.IsActive.Should().BeFalse();
        seller.IsActive.Should().BeFalse();
        _refreshTokenRepository.Verify(
            r => r.RevokeAllByUserIdAsync(seller.Id, _timeProvider.GetUtcNow().UtcDateTime, It.IsAny<CancellationToken>()),
            Times.Once);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task UpdateAsync_WhenEmailDuplicatesAnotherUser_ShouldThrowConflictException()
    {
        var seller = User.Create("Vendedor", "seller@rotasync.dev", "hash", UserRole.Seller);
        var request = new UpdateSellerRequest("Vendedor", "other@rotasync.dev", true);
        _userRepository.Setup(r => r.GetSellerByIdAsync(seller.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(seller);
        _userRepository.Setup(r => r.ExistsByEmailAsync("other@rotasync.dev", seller.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        var act = () => _sut.UpdateAsync(seller.Id, request);

        await act.Should().ThrowAsync<ConflictException>();
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task UpdateAsync_WhenSellerDoesNotExist_ShouldThrowNotFoundException()
    {
        var id = Guid.NewGuid();
        var request = new UpdateSellerRequest("Vendedor", "seller@rotasync.dev", true);
        _userRepository.Setup(r => r.GetSellerByIdAsync(id, It.IsAny<CancellationToken>()))
            .ReturnsAsync((User?)null);

        var act = () => _sut.UpdateAsync(id, request);

        await act.Should().ThrowAsync<NotFoundException>();
    }

    [Fact]
    public async Task DeleteAsync_ShouldSoftDeleteSellerAndRevokeAllRefreshTokens()
    {
        var seller = User.Create("Vendedor", "seller@rotasync.dev", "hash", UserRole.Seller);
        _userRepository.Setup(r => r.GetSellerByIdAsync(seller.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(seller);

        await _sut.DeleteAsync(seller.Id);

        seller.IsDeleted.Should().BeTrue();
        seller.UpdatedAt.Should().Be(_timeProvider.GetUtcNow().UtcDateTime);
        _refreshTokenRepository.Verify(
            r => r.RevokeAllByUserIdAsync(seller.Id, _timeProvider.GetUtcNow().UtcDateTime, It.IsAny<CancellationToken>()),
            Times.Once);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task DeleteAsync_WhenSellerDoesNotExist_ShouldThrowNotFoundException()
    {
        var id = Guid.NewGuid();
        _userRepository.Setup(r => r.GetSellerByIdAsync(id, It.IsAny<CancellationToken>()))
            .ReturnsAsync((User?)null);

        var act = () => _sut.DeleteAsync(id);

        await act.Should().ThrowAsync<NotFoundException>();
        _refreshTokenRepository.Verify(r => r.RevokeAllByUserIdAsync(It.IsAny<Guid>(), It.IsAny<DateTime>(), It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task GetByIdAsync_WhenSellerExists_ShouldReturnDto()
    {
        var seller = User.Create("Vendedor", "seller@rotasync.dev", "hash", UserRole.Seller);
        _userRepository.Setup(r => r.GetSellerByIdAsync(seller.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(seller);

        var result = await _sut.GetByIdAsync(seller.Id);

        result.Id.Should().Be(seller.Id);
        result.Name.Should().Be("Vendedor");
        result.Email.Should().Be("seller@rotasync.dev");
        result.IsActive.Should().BeTrue();
    }

    [Fact]
    public async Task GetByIdAsync_WhenSellerDoesNotExist_ShouldThrowNotFoundException()
    {
        var id = Guid.NewGuid();
        _userRepository.Setup(r => r.GetSellerByIdAsync(id, It.IsAny<CancellationToken>()))
            .ReturnsAsync((User?)null);

        var act = () => _sut.GetByIdAsync(id);

        await act.Should().ThrowAsync<NotFoundException>();
    }

    [Fact]
    public async Task GetPagedAsync_ShouldReturnPagedSellerDtos()
    {
        var seller1 = User.Create("Ana", "ana@rotasync.dev", "hash1", UserRole.Seller);
        var seller2 = User.Create("Bruno", "bruno@rotasync.dev", "hash2", UserRole.Seller);
        _userRepository.Setup(r => r.GetSellersPagedAsync("a", true, 1, 10, It.IsAny<CancellationToken>()))
            .ReturnsAsync(([seller1, seller2], 2));

        var result = await _sut.GetPagedAsync("a", true, 1, 10);

        result.Page.Should().Be(1);
        result.PageSize.Should().Be(10);
        result.TotalCount.Should().Be(2);
        result.Items.Should().HaveCount(2);
        result.Items.Select(x => x.Email).Should().Equal("ana@rotasync.dev", "bruno@rotasync.dev");
    }

    [Theory]
    [InlineData(0, 20)]
    [InlineData(1, 0)]
    [InlineData(1, 101)]
    public async Task GetPagedAsync_WithInvalidPagination_ShouldThrowDomainException(int page, int pageSize)
    {
        var act = () => _sut.GetPagedAsync(null, null, page, pageSize);

        await act.Should().ThrowAsync<DomainException>();
    }

    [Fact]
    public void UpdateValidator_WhenPermissionsViolateDependencies_ShouldFail()
    {
        var invalidPermissions = new UserPermissionsDto(
            Orders: new ResourcePermissionsDto(Read: false, Create: true, Update: false, Delete: false),
            Products: new ResourcePermissionsDto(Read: false, Create: false, Update: false, Delete: false),
            Customers: new ResourcePermissionsDto(Read: true, Create: false, Update: false, Delete: false));

        var request = new UpdateSellerRequest("Vendedor", "seller@rotasync.dev", true, null, invalidPermissions);

        var result = _updateValidator.Validate(request);

        result.IsValid.Should().BeFalse();
        result.Errors.Should().Contain(e => e.PropertyName == "Permissions");
    }

    [Fact]
    public void UpdateValidator_WhenPermissionGroupIsNull_ShouldFail()
    {
        var invalidPermissions = new UserPermissionsDto(
            Orders: null!,
            Products: new ResourcePermissionsDto(Read: true, Create: false, Update: false, Delete: false),
            Customers: new ResourcePermissionsDto(Read: true, Create: false, Update: false, Delete: false));

        var request = new UpdateSellerRequest("Vendedor", "seller@rotasync.dev", true, null, invalidPermissions);

        var result = _updateValidator.Validate(request);

        result.IsValid.Should().BeFalse();
        result.Errors.Should().Contain(e => e.PropertyName == "Permissions.Orders");
    }

    [Fact]
    public async Task UpdateAsync_WhenPermissionsOmitted_ShouldPreserveExistingPermissions()
    {
        var seller = User.Create("Vendedor", "seller@rotasync.dev", "hash", UserRole.Seller);
        var customPermissions = new UserPermissions(
            Orders: new ResourcePermissions(Read: true, Create: true, Update: true, Delete: false),
            Products: new ResourcePermissions(Read: true, Create: true, Update: false, Delete: false),
            Customers: new ResourcePermissions(Read: true, Create: true, Update: false, Delete: false));
        seller.UpdatePermissions(customPermissions);

        var request = new UpdateSellerRequest("Vendedor Atualizado", "seller@rotasync.dev", true, null, Permissions: null);
        _userRepository.Setup(r => r.GetSellerByIdAsync(seller.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(seller);
        _userRepository.Setup(r => r.ExistsByEmailAsync("seller@rotasync.dev", seller.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        var result = await _sut.UpdateAsync(seller.Id, request);

        seller.Permissions.Should().Be(customPermissions);
        result.Permissions.Should().Be(UserPermissionsDto.FromDomain(customPermissions));
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task UpdateAsync_WhenPermissionsProvided_ShouldUpdatePermissions()
    {
        var seller = User.Create("Vendedor", "seller@rotasync.dev", "hash", UserRole.Seller);
        var newPermissions = new UserPermissionsDto(
            Orders: new ResourcePermissionsDto(Read: true, Create: false, Update: false, Delete: false),
            Products: new ResourcePermissionsDto(Read: true, Create: true, Update: true, Delete: false),
            Customers: new ResourcePermissionsDto(Read: true, Create: false, Update: false, Delete: false));

        var request = new UpdateSellerRequest("Vendedor", "seller@rotasync.dev", true, null, newPermissions);
        _userRepository.Setup(r => r.GetSellerByIdAsync(seller.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(seller);
        _userRepository.Setup(r => r.ExistsByEmailAsync("seller@rotasync.dev", seller.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        var result = await _sut.UpdateAsync(seller.Id, request);

        seller.Permissions.Should().Be(newPermissions.ToDomain());
        result.Permissions.Should().Be(newPermissions);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task UpdateAsync_WhenPermissionsViolateDependencies_ShouldThrowValidationException()
    {
        var seller = User.Create("Vendedor", "seller@rotasync.dev", "hash", UserRole.Seller);
        var invalidPermissions = new UserPermissionsDto(
            Orders: new ResourcePermissionsDto(Read: true, Create: true, Update: false, Delete: false),
            Products: new ResourcePermissionsDto(Read: false, Create: false, Update: false, Delete: false),
            Customers: new ResourcePermissionsDto(Read: true, Create: false, Update: false, Delete: false));

        var request = new UpdateSellerRequest("Vendedor", "seller@rotasync.dev", true, null, invalidPermissions);

        var act = () => _sut.UpdateAsync(seller.Id, request);

        await act.Should().ThrowAsync<ValidationException>();
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }
}
