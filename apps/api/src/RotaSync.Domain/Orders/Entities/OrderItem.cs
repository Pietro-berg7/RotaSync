using RotaSync.Domain.Common.Entities;
using RotaSync.Domain.Common.Exceptions;

namespace RotaSync.Domain.Orders.Entities;

public class OrderItem : Entity
{
    public Guid OrderId { get; private set; }
    public Guid ProductId { get; private set; }
    public int Quantity { get; private set; }
    public decimal UnitPrice { get; private set; }
    public decimal Total { get; private set; }

    private OrderItem() { }

    internal static OrderItem Create(Guid orderId, Guid productId, int quantity, decimal unitPrice)
    {
        if (productId == Guid.Empty)
        {
            throw new DomainException("ProductId is required.");
        }

        if (quantity is < 1 or > 9999)
        {
            throw new DomainException("Item quantity must be between 1 and 9999.");
        }

        if (unitPrice <= 0)
        {
            throw new DomainException("Unit price must be greater than zero.");
        }

        return new OrderItem
        {
            OrderId = orderId,
            ProductId = productId,
            Quantity = quantity,
            UnitPrice = unitPrice,
            Total = Math.Round(quantity * unitPrice, 2, MidpointRounding.AwayFromZero)
        };
    }
}
