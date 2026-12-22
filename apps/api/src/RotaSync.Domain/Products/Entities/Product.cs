using RotaSync.Domain.Common.Entities;
using RotaSync.Domain.Common.Exceptions;

namespace RotaSync.Domain.Products.Entities;

public class Product : SoftDeletableEntity
{
    public string Sku { get; private set; } = string.Empty;
    public string Name { get; private set; } = string.Empty;
    public decimal Price { get; private set; }
    public int StockQty { get; private set; }
    public bool IsActive { get; private set; } = true;
    public uint Version { get; private set; }

    private Product() { }

    public static Product Create(
        string sku,
        string name,
        decimal price,
        int stockQty,
        bool isActive = true)
    {
        if (stockQty < 0)
        {
            throw new DomainException("Initial stock quantity cannot be negative.");
        }

        var product = new Product();
        product.ApplyCore(sku, name, price, isActive);
        product.StockQty = stockQty;
        return product;
    }

    public void Update(string sku, string name, decimal price, bool isActive)
    {
        ApplyCore(sku, name, price, isActive);
    }

    public void AdjustStock(int delta)
    {
        if (delta == 0)
        {
            throw new DomainException("Stock adjustment delta cannot be zero.");
        }

        var nextQty = (long)StockQty + delta;
        if (nextQty < 0)
        {
            throw new UnprocessableEntityException("Stock quantity cannot become negative.");
        }

        if (nextQty > int.MaxValue)
        {
            throw new DomainException("Stock quantity exceeds the maximum allowed value.");
        }

        StockQty = (int)nextQty;
    }

    public void DebitStock(int quantity)
    {
        if (quantity <= 0)
        {
            throw new DomainException("Debit quantity must be greater than zero.");
        }

        if (StockQty < quantity)
        {
            throw new ConflictException(
                $"Insufficient stock for product '{Sku}'. Available: {StockQty}, requested: {quantity}.",
                ConflictCodes.InsufficientStock);
        }

        StockQty -= quantity;
    }

    public void CreditStock(int quantity)
    {
        if (quantity <= 0)
        {
            throw new DomainException("Credit quantity must be greater than zero.");
        }

        var nextQty = (long)StockQty + quantity;
        if (nextQty > int.MaxValue)
        {
            throw new DomainException("Stock quantity exceeds the maximum allowed value.");
        }

        StockQty = (int)nextQty;
    }

    public void SetVersion(uint version)
    {
        Version = version;
    }

    public static string NormalizeSku(string sku)
    {
        if (string.IsNullOrWhiteSpace(sku))
        {
            throw new DomainException("Product SKU is required.");
        }

        return sku.Trim().ToUpperInvariant();
    }

    private void ApplyCore(string sku, string name, decimal price, bool isActive)
    {
        if (string.IsNullOrWhiteSpace(name))
        {
            throw new DomainException("Product name is required.");
        }

        if (price <= 0)
        {
            throw new DomainException("Product price must be greater than zero.");
        }

        Sku = NormalizeSku(sku);
        Name = name.Trim();
        Price = price;
        IsActive = isActive;
    }
}
