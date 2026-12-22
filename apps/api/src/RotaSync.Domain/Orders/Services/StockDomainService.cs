using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Orders.Entities;
using RotaSync.Domain.Products.Entities;

namespace RotaSync.Domain.Orders.Services;

public sealed class StockDomainService
{
    public void DebitForOrder(Order order, IReadOnlyDictionary<Guid, Product> products)
    {
        ArgumentNullException.ThrowIfNull(order);
        ArgumentNullException.ThrowIfNull(products);

        var quantitiesByProduct = order.Items
            .GroupBy(i => i.ProductId)
            .Select(g => (ProductId: g.Key, Quantity: g.Sum(i => i.Quantity)))
            .ToList();

        // Validate all items before mutating any product so there are never partial changes.
        foreach (var (productId, quantity) in quantitiesByProduct)
        {
            if (!products.TryGetValue(productId, out var product))
            {
                throw new NotFoundException($"Product '{productId}' was not found.");
            }

            if (product.StockQty < quantity)
            {
                throw new ConflictException(
                    $"Insufficient stock for product '{product.Sku}'. Available: {product.StockQty}, requested: {quantity}.",
                    ConflictCodes.InsufficientStock);
            }
        }

        foreach (var (productId, quantity) in quantitiesByProduct)
        {
            products[productId].DebitStock(quantity);
        }
    }

    public void RestoreForOrder(Order order, IReadOnlyDictionary<Guid, Product> products)
    {
        ArgumentNullException.ThrowIfNull(order);
        ArgumentNullException.ThrowIfNull(products);

        var quantitiesByProduct = order.Items
            .GroupBy(i => i.ProductId)
            .Select(g => (ProductId: g.Key, Quantity: g.Sum(i => i.Quantity)))
            .ToList();

        foreach (var (productId, _) in quantitiesByProduct)
        {
            if (!products.ContainsKey(productId))
            {
                throw new NotFoundException($"Product '{productId}' was not found.");
            }
        }

        foreach (var (productId, quantity) in quantitiesByProduct)
        {
            products[productId].CreditStock(quantity);
        }
    }
}
