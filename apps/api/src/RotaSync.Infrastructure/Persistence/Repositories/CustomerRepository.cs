using Microsoft.EntityFrameworkCore;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Domain.Customers.Entities;
using RotaSync.Infrastructure.Persistence.Context;

namespace RotaSync.Infrastructure.Persistence.Repositories;

public sealed class CustomerRepository : ICustomerRepository
{
    private readonly ApplicationDbContext _dbContext;

    public CustomerRepository(ApplicationDbContext dbContext)
    {
        _dbContext = dbContext;
    }

    public Task<Customer?> GetByIdAsync(Guid id, CancellationToken cancellationToken = default)
    {
        return _dbContext.Customers
            .FirstOrDefaultAsync(customer => customer.Id == id, cancellationToken);
    }

    public Task<bool> ExistsByDocumentAsync(
        string document,
        Guid? excludeId = null,
        CancellationToken cancellationToken = default)
    {
        var normalizedDigits = ExtractDigits(document);
        var query = _dbContext.Customers
            .Where(customer => customer.Document == normalizedDigits);

        if (excludeId.HasValue)
        {
            query = query.Where(customer => customer.Id != excludeId.Value);
        }

        return query.AnyAsync(cancellationToken);
    }

    public async Task<(IReadOnlyList<Customer> Items, int TotalCount)> GetPagedAsync(
        string? search,
        int page,
        int pageSize,
        CancellationToken cancellationToken = default)
    {
        var query = _dbContext.Customers.AsNoTracking();

        if (!string.IsNullOrWhiteSpace(search))
        {
            var trimmed = search.Trim();
            var pattern = $"%{EscapeLikePattern(trimmed)}%";
            var digits = ExtractDigits(trimmed);

            if (!string.IsNullOrEmpty(digits))
            {
                var digitsPattern = $"%{digits}%";
                query = query.Where(customer =>
                    EF.Functions.ILike(customer.Name, pattern) ||
                    EF.Functions.ILike(customer.Document, digitsPattern));
            }
            else
            {
                query = query.Where(customer => EF.Functions.ILike(customer.Name, pattern));
            }
        }

        var totalCount = await query.CountAsync(cancellationToken);

        var items = await query
            .OrderBy(customer => customer.Name)
            .ThenBy(customer => customer.Id)
            .Skip((page - 1) * pageSize)
            .Take(pageSize)
            .ToListAsync(cancellationToken);

        return (items, totalCount);
    }

    public async Task<IReadOnlyList<Customer>> GetAllForSnapshotAsync(
        CancellationToken cancellationToken = default)
    {
        return await _dbContext.Customers
            .AsNoTracking()
            .OrderBy(customer => customer.Name)
            .ThenBy(customer => customer.Id)
            .ToListAsync(cancellationToken);
    }

    public async Task AddAsync(Customer customer, CancellationToken cancellationToken = default)
    {
        await _dbContext.Customers.AddAsync(customer, cancellationToken);
    }

    private static string ExtractDigits(string input)
    {
        return new string(input.Where(char.IsDigit).ToArray());
    }

    private static string EscapeLikePattern(string value)
    {
        return value
            .Replace("\\", "\\\\")
            .Replace("%", "\\%")
            .Replace("_", "\\_");
    }
}
