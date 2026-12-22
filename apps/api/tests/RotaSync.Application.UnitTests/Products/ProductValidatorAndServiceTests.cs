using FluentAssertions;
using FluentValidation;
using Moq;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Application.Features.Products;
using RotaSync.Application.Features.Products.DTOs;
using RotaSync.Application.Features.Products.Validators;
using RotaSync.Application.UnitTests.Common;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Products.Entities;

namespace RotaSync.Application.UnitTests.Products;

public class ProductValidatorAndServiceTests
{
    private readonly Mock<IProductRepository> _productRepository = new();
    private readonly Mock<IUnitOfWork> _unitOfWork = new();
    private readonly MutableTimeProvider _timeProvider = new(new DateTimeOffset(2026, 12, 22, 10, 0, 0, TimeSpan.Zero));
    private readonly CreateProductRequestValidator _createValidator = new();
    private readonly UpdateProductRequestValidator _updateValidator = new();
    private readonly AdjustStockRequestValidator _adjustStockValidator = new();
    private readonly ProductService _sut;

    public ProductValidatorAndServiceTests()
    {
        _sut = new ProductService(
            _productRepository.Object,
            _unitOfWork.Object,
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
        _productRepository.Setup(r => r.GetByIdAsync(product.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(product);
        _productRepository.Setup(r => r.ExistsBySkuAsync("ROT-001", product.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        var result = await _sut.UpdateAsync(product.Id, new UpdateProductRequest("rot-001", "Novo", 19.90m, false));

        result.Should().BeEquivalentTo(new
        {
            Sku = "ROT-001",
            Name = "Novo",
            Price = 19.90m,
            StockQty = 25,
            IsActive = false
        });
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task AdjustStockAsync_WhenResultIsValid_ShouldPersistNewStockQty()
    {
        var product = Product.Create("ROT-001", "Item", 10m, 10);
        _productRepository.Setup(r => r.GetByIdAsync(product.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(product);

        var result = await _sut.AdjustStockAsync(product.Id, new AdjustStockRequest(-4, "Avaria"));

        result.StockQty.Should().Be(6);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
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
}
