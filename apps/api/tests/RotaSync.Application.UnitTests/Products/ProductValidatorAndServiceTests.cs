using FluentAssertions;
using FluentValidation;
using Moq;
using RotaSync.Application.Common.Abstractions.Authentication;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Application.Features.Products;
using RotaSync.Application.Features.Products.DTOs;
using RotaSync.Application.Features.Products.Validators;
using RotaSync.Application.UnitTests.Common;
using RotaSync.Domain.Auditing.Entities;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Products.Entities;

namespace RotaSync.Application.UnitTests.Products;

public class ProductValidatorAndServiceTests
{
    private readonly Mock<IProductRepository> _productRepository = new();
    private readonly Mock<IAuditLogRepository> _auditLogRepository = new();
    private readonly Mock<IUnitOfWork> _unitOfWork = new();
    private readonly Mock<ICurrentUser> _currentUser = new();
    private readonly MutableTimeProvider _timeProvider = new(new DateTimeOffset(2026, 12, 22, 10, 0, 0, TimeSpan.Zero));
    private readonly CreateProductRequestValidator _createValidator = new();
    private readonly UpdateProductRequestValidator _updateValidator = new();
    private readonly AdjustStockRequestValidator _adjustStockValidator = new();
    private readonly ProductService _sut;
    private readonly Guid _userId = Guid.NewGuid();

    public ProductValidatorAndServiceTests()
    {
        _currentUser.SetupGet(u => u.UserId).Returns(_userId);
        _unitOfWork
            .Setup(u => u.ExecuteInTransactionAsync(It.IsAny<Func<CancellationToken, Task<ProductDto>>>(), It.IsAny<CancellationToken>()))
            .Returns((Func<CancellationToken, Task<ProductDto>> op, CancellationToken ct) => op(ct));

        _sut = new ProductService(
            _productRepository.Object,
            _auditLogRepository.Object,
            _unitOfWork.Object,
            _currentUser.Object,
            _timeProvider,
            _createValidator,
            _updateValidator,
            _adjustStockValidator);
    }

    [Fact]
    public void CreateValidator_ShouldRejectInvalidFields()
    {
        var request = new CreateProductRequest(new string('S', 41), new string('N', 151), 0m, -1);

        var result = _createValidator.Validate(request);

        result.IsValid.Should().BeFalse();
        result.Errors.Select(e => e.PropertyName).Should().Contain(["Sku", "Name", "Price", "StockQty"]);
    }

    [Fact]
    public void AdjustStockValidator_ShouldRejectZeroDeltaAndEmptyReason()
    {
        var request = new AdjustStockRequest(0, "   ");

        var result = _adjustStockValidator.Validate(request);

        result.IsValid.Should().BeFalse();
        result.Errors.Select(e => e.PropertyName).Should().Contain(["Delta", "Reason"]);
    }

    [Fact]
    public async Task CreateAsync_WhenSkuIsDuplicate_ShouldThrowConflictException()
    {
        var request = new CreateProductRequest("rot-001", "Café", 12.50m, 10);
        _productRepository.Setup(r => r.ExistsBySkuAsync("ROT-001", null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        var act = () => _sut.CreateAsync(request);

        await act.Should().ThrowAsync<ConflictException>();
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task UpdateAsync_ShouldNotChangeStockQty()
    {
        var product = Product.Create("ROT-001", "Antigo", 10m, 25, isActive: true);
        product.SetVersion(7);
        _productRepository.Setup(r => r.GetByIdAsync(product.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(product);
        _productRepository.Setup(r => r.ExistsBySkuAsync("ROT-001", product.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        var result = await _sut.UpdateAsync(product.Id, new UpdateProductRequest("rot-001", "Novo", 19.90m, false, Version: 7));

        result.Should().BeEquivalentTo(new
        {
            Sku = "ROT-001",
            Name = "Novo",
            Price = 19.90m,
            StockQty = 25,
            IsActive = false,
            Version = 7u
        });
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task UpdateAsync_WhenVersionMismatches_ShouldThrowVersionConflict()
    {
        var product = Product.Create("ROT-001", "Antigo", 10m, 25, isActive: true);
        product.SetVersion(7);
        _productRepository.Setup(r => r.GetByIdAsync(product.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(product);

        var act = () => _sut.UpdateAsync(product.Id, new UpdateProductRequest("rot-001", "Novo", 19.90m, true, Version: 6));

        (await act.Should().ThrowAsync<ConflictException>())
            .Which.Code.Should().Be(ConflictCodes.VersionConflict);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task AdjustStockAsync_WhenResultIsValid_ShouldPersistNewStockQtyAndAuditLog()
    {
        var product = Product.Create("ROT-001", "Item", 10m, 10);
        product.SetVersion(3);
        _productRepository.Setup(r => r.GetByIdAsync(product.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(product);

        AuditLog? capturedLog = null;
        _auditLogRepository
            .Setup(r => r.AddAsync(It.IsAny<AuditLog>(), It.IsAny<CancellationToken>()))
            .Callback<AuditLog, CancellationToken>((log, _) => capturedLog = log)
            .Returns(Task.CompletedTask);

        var result = await _sut.AdjustStockAsync(product.Id, new AdjustStockRequest(-4, "Avaria", Version: 3));

        result.StockQty.Should().Be(6);
        capturedLog.Should().NotBeNull();
        capturedLog!.UserId.Should().Be(_userId);
        capturedLog.Entity.Should().Be("Product");
        capturedLog.EntityId.Should().Be(product.Id);
        capturedLog.Action.Should().Be("StockAdjustment");
        capturedLog.After.Should().Contain("Avaria");
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task AdjustStockAsync_WhenVersionMismatches_ShouldThrowVersionConflictAndNotWriteAudit()
    {
        var product = Product.Create("ROT-001", "Item", 10m, 10);
        product.SetVersion(3);
        _productRepository.Setup(r => r.GetByIdAsync(product.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(product);

        var act = () => _sut.AdjustStockAsync(product.Id, new AdjustStockRequest(-4, "Avaria", Version: 2));

        (await act.Should().ThrowAsync<ConflictException>())
            .Which.Code.Should().Be(ConflictCodes.VersionConflict);
        _auditLogRepository.Verify(r => r.AddAsync(It.IsAny<AuditLog>(), It.IsAny<CancellationToken>()), Times.Never);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task AdjustStockAsync_WhenResultIsNegative_ShouldThrowUnprocessableEntityAndNotSave()
    {
        var product = Product.Create("ROT-001", "Item", 10m, 3);
        _productRepository.Setup(r => r.GetByIdAsync(product.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(product);

        var act = () => _sut.AdjustStockAsync(product.Id, new AdjustStockRequest(-4, "Saída"));

        await act.Should().ThrowAsync<UnprocessableEntityException>()
            .WithMessage("Stock quantity cannot become negative.");
        product.StockQty.Should().Be(3);
        _auditLogRepository.Verify(r => r.AddAsync(It.IsAny<AuditLog>(), It.IsAny<CancellationToken>()), Times.Never);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task AdjustStockAsync_WithZeroDelta_ShouldThrowValidationException()
    {
        var act = () => _sut.AdjustStockAsync(Guid.NewGuid(), new AdjustStockRequest(0, "Ajuste"));

        await act.Should().ThrowAsync<ValidationException>();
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
    public async Task CreateAsync_WhenRoleIsSeller_ShouldForceInitialStockQtyToZero()
    {
        _currentUser.SetupGet(u => u.Role).Returns("Seller");
        _productRepository.Setup(r => r.ExistsBySkuAsync("ROT-010", null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        var result = await _sut.CreateAsync(new CreateProductRequest("rot-010", "Produto Vendedor", 25m, 99));

        result.StockQty.Should().Be(0);
        _productRepository.Verify(r => r.AddAsync(
            It.Is<Product>(p => p.Sku == "ROT-010" && p.StockQty == 0),
            It.IsAny<CancellationToken>()), Times.Once);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task CreateAsync_WhenRoleIsAdmin_ShouldPreserveRequestedStockQty()
    {
        _currentUser.SetupGet(u => u.Role).Returns("Admin");
        _productRepository.Setup(r => r.ExistsBySkuAsync("ROT-011", null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        var result = await _sut.CreateAsync(new CreateProductRequest("rot-011", "Produto Admin", 25m, 42));

        result.StockQty.Should().Be(42);
        _productRepository.Verify(r => r.AddAsync(
            It.Is<Product>(p => p.Sku == "ROT-011" && p.StockQty == 42),
            It.IsAny<CancellationToken>()), Times.Once);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }
}
