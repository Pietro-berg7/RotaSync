using RotaSync.Domain.Common.Entities;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Customers.Validation;

namespace RotaSync.Domain.Customers.Entities;

public class Customer : SoftDeletableEntity
{
    public string Name { get; private set; } = string.Empty;
    public string Document { get; private set; } = string.Empty;
    public string? Email { get; private set; }
    public string? Phone { get; private set; }
    public string? City { get; private set; }
    public string? State { get; private set; }

    private Customer() { }

    public static Customer Create(
        string name,
        string document,
        string? email,
        string? phone,
        string? city,
        string? state)
    {
        var customer = new Customer();
        customer.Apply(name, document, email, phone, city, state);
        return customer;
    }

    public void Update(
        string name,
        string document,
        string? email,
        string? phone,
        string? city,
        string? state)
    {
        Apply(name, document, email, phone, city, state);
    }

    private void Apply(
        string name,
        string document,
        string? email,
        string? phone,
        string? city,
        string? state)
    {
        if (string.IsNullOrWhiteSpace(name))
        {
            throw new DomainException("Customer name is required.");
        }

        var normalizedDocument = BrazilianDocument.Normalize(document);
        if (!BrazilianDocument.IsValid(normalizedDocument))
        {
            throw new DomainException("Invalid CPF or CNPJ document.");
        }

        var normalizedState = BrazilianStates.Normalize(state);
        if (normalizedState is not null && !BrazilianStates.IsValid(normalizedState))
        {
            throw new DomainException("Invalid Brazilian state (UF).");
        }

        Name = name.Trim();
        Document = normalizedDocument;
        Email = string.IsNullOrWhiteSpace(email) ? null : email.Trim().ToLowerInvariant();
        Phone = string.IsNullOrWhiteSpace(phone) ? null : phone.Trim();
        City = string.IsNullOrWhiteSpace(city) ? null : city.Trim();
        State = normalizedState;
    }
}
