using RotaSync.Domain.Common.Entities;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Orders.Enums;

namespace RotaSync.Domain.Orders.Entities;

public class Order : SoftDeletableEntity
{
    private readonly List<OrderItem> _items = [];

    public int Number { get; private set; }
    public Guid ClientRequestId { get; private set; }
    public Guid CustomerId { get; private set; }
    public Guid SellerId { get; private set; }
    public OrderStatus Status { get; private set; } = OrderStatus.Pending;
    public string? Notes { get; private set; }
    public decimal Total { get; private set; }
    public DateTime CreatedAtDevice { get; private set; }
    public DateTime SyncedAt { get; private set; }
    public uint Version { get; private set; }

    public IReadOnlyCollection<OrderItem> Items => _items.AsReadOnly();

    private Order() { }

    public static Order Create(
        Guid clientRequestId,
        Guid customerId,
        Guid sellerId,
        DateTime createdAtDevice,
        DateTime syncedAt,
        string? notes = null)
    {
        if (clientRequestId == Guid.Empty)
        {
            throw new DomainException("ClientRequestId is required.");
        }

        if (customerId == Guid.Empty)
        {
            throw new DomainException("CustomerId is required.");
        }

        if (sellerId == Guid.Empty)
        {
            throw new DomainException("SellerId is required.");
        }

        var normalizedNotes = NormalizeNotes(notes);

        return new Order
        {
            ClientRequestId = clientRequestId,
            CustomerId = customerId,
            SellerId = sellerId,
            Status = OrderStatus.Pending,
            Notes = normalizedNotes,
            Total = 0m,
            CreatedAtDevice = NormalizeUtc(createdAtDevice),
            SyncedAt = NormalizeUtc(syncedAt)
        };
    }

    public OrderItem AddItem(Guid productId, int quantity, decimal unitPrice)
    {
        if (_items.Any(i => i.ProductId == productId))
        {
            throw new DomainException($"Product '{productId}' is already present in this order.");
        }

        var item = OrderItem.Create(Id, productId, quantity, unitPrice);
        _items.Add(item);
        Total = _items.Sum(i => i.Total);
        return item;
    }

    public void AssignNumber(int number)
    {
        if (number <= 0)
        {
            throw new DomainException("Order number must be greater than zero.");
        }

        Number = number;
    }

    public void SetSyncedAt(DateTime syncedAt)
    {
        SyncedAt = NormalizeUtc(syncedAt);
    }

    public void SetVersion(uint version)
    {
        Version = version;
    }

    public void Approve()
    {
        if (Status != OrderStatus.Pending)
        {
            throw new ConflictException(
                $"Order cannot be approved from status '{Status}'.",
                ConflictCodes.InvalidOrderTransition);
        }

        Status = OrderStatus.Approved;
    }

    public void Invoice()
    {
        if (Status != OrderStatus.Approved)
        {
            throw new ConflictException(
                $"Order cannot be invoiced from status '{Status}'.",
                ConflictCodes.InvalidOrderTransition);
        }

        Status = OrderStatus.Invoiced;
    }

    public void Cancel()
    {
        if (Status == OrderStatus.Canceled)
        {
            throw new ConflictException(
                "Order is already canceled.",
                ConflictCodes.InvalidOrderTransition);
        }

        Status = OrderStatus.Canceled;
    }

    public void UpdatePending(
        Guid customerId,
        string? notes,
        IReadOnlyList<(Guid ProductId, int Quantity, decimal UnitPrice)> items,
        DateTime updatedAtUtc)
    {
        if (Status != OrderStatus.Pending)
        {
            throw new ConflictException(
                $"Order cannot be updated from status '{Status}'.",
                ConflictCodes.InvalidOrderTransition);
        }

        if (customerId == Guid.Empty)
        {
            throw new DomainException("CustomerId is required.");
        }

        ArgumentNullException.ThrowIfNull(items);
        if (items.Count == 0)
        {
            throw new DomainException("Order must contain at least one item.");
        }

        var seenProducts = new HashSet<Guid>();
        var newItems = new List<OrderItem>(items.Count);
        foreach (var item in items)
        {
            if (!seenProducts.Add(item.ProductId))
            {
                throw new DomainException($"Product '{item.ProductId}' is already present in this order.");
            }

            newItems.Add(OrderItem.Create(Id, item.ProductId, item.Quantity, item.UnitPrice));
        }

        var normalizedNotes = NormalizeNotes(notes);
        var normalizedUpdatedAt = NormalizeUtc(updatedAtUtc);

        _items.Clear();
        _items.AddRange(newItems);
        CustomerId = customerId;
        Notes = normalizedNotes;
        Total = _items.Sum(i => i.Total);
        SetAuditTimestamps(normalizedUpdatedAt, isNew: false);
    }

    private static string? NormalizeNotes(string? notes)
    {
        if (string.IsNullOrWhiteSpace(notes))
        {
            return null;
        }

        var trimmed = notes.Trim();
        if (trimmed.Length > 500)
        {
            throw new DomainException("Order notes cannot exceed 500 characters.");
        }

        return trimmed;
    }

    private static DateTime NormalizeUtc(DateTime value) => value.Kind switch
    {
        DateTimeKind.Utc => value,
        DateTimeKind.Local => value.ToUniversalTime(),
        _ => DateTime.SpecifyKind(value, DateTimeKind.Utc)
    };
}
