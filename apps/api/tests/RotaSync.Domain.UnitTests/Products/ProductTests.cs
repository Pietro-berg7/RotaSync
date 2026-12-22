using FluentAssertions;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Products.Entities;

namespace RotaSync.Domain.UnitTests.Products;

public class ProductTests
{
    [Fact]
    public void Create_ShouldNormalizeSkuAndTrimName()
    {
        var product = Product.Create(" rot-001 ", "  Água Mineral 500ml  ", 3.50m, 120);

        product.Should().BeEquivalentTo(new
        {
            Sku = "ROT-001",
            Name = "Água Mineral 500ml",
            Price = 3.50m,
            StockQty = 120,
            IsActive = true,
            IsDeleted = false
        });
    }

    [Theory]
    [InlineData(0)]
    [InlineData(-10)]
    public void Create_WithNonPositivePrice_ShouldThrowDomainException(decimal price)
    {
        var act = () => Product.Create("ROT-001", "Produto", price, 10);

        act.Should().Throw<DomainException>().WithMessage("*price*");
    }

    [Fact]
    public void Create_WithNegativeInitialStock_ShouldThrowDomainException()
    {
        var act = () => Product.Create("ROT-001", "Produto", 10m, -1);

        act.Should().Throw<DomainException>().WithMessage("*negative*");
    }

    [Fact]
    public void Update_ShouldPreserveStockQty()
    {
        var product = Product.Create("ROT-001", "Original", 15m, 42, isActive: true);

        product.Update("rot-001-b", "Atualizado", 22.90m, isActive: false);

        product.Should().BeEquivalentTo(new
        {
            Sku = "ROT-001-B",
            Name = "Atualizado",
            Price = 22.90m,
            StockQty = 42,
            IsActive = false
        });
    }

    [Fact]
    public void AdjustStock_WithValidPositiveAndNegativeDeltas_ShouldUpdateStockQty()
    {
        var product = Product.Create("ROT-001", "Item", 10m, 10);

        product.AdjustStock(5);
        product.StockQty.Should().Be(15);

        product.AdjustStock(-15);
        product.StockQty.Should().Be(0);
    }

    [Fact]
    public void AdjustStock_WithZeroDelta_ShouldThrowDomainException()
    {
        var product = Product.Create("ROT-001", "Item", 10m, 10);

        var act = () => product.AdjustStock(0);

        act.Should().Throw<DomainException>().WithMessage("*zero*");
    }

    [Fact]
    public void AdjustStock_ResultingInNegativeStock_ShouldThrowUnprocessableEntityExceptionWithoutChangingStock()
    {
        var product = Product.Create("ROT-001", "Item", 10m, 5);

        var act = () => product.AdjustStock(-6);

        act.Should().Throw<UnprocessableEntityException>()
            .WithMessage("Stock quantity cannot become negative.");
        product.StockQty.Should().Be(5);
    }

    [Fact]
    public void UnprocessableEntityException_ShouldDeriveFromDomainException()
    {
        var ex = new UnprocessableEntityException("Cannot process");

        ex.Should().BeAssignableTo<DomainException>().Which.Message.Should().Be("Cannot process");
    }
}
