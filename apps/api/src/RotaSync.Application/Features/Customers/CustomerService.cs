using FluentValidation;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Application.Common.Models;
using RotaSync.Application.Features.Customers.DTOs;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Customers.Entities;
using RotaSync.Domain.Customers.Validation;

namespace RotaSync.Application.Features.Customers;

public sealed class CustomerService(
    ICustomerRepository customerRepository,
    IUnitOfWork unitOfWork,
    TimeProvider timeProvider,
    IValidator<CreateCustomerRequest> createValidator,
    IValidator<UpdateCustomerRequest> updateValidator) : ICustomerService
{
    public async Task<PagedResult<CustomerDto>> GetPagedAsync(
        string? search,
        int page,
        int pageSize,
        CancellationToken ct = default)
    {
        if (page < 1)
        {
            throw new DomainException("Page must be greater than or equal to 1.");
        }

        if (pageSize is < 1 or > 100)
        {
            throw new DomainException("PageSize must be between 1 and 100.");
        }

        var (items, totalCount) = await customerRepository.GetPagedAsync(search, page, pageSize, ct);
        var dtos = items.Select(ToDto).ToList();

        return new PagedResult<CustomerDto>(dtos, page, pageSize, totalCount);
    }

    public async Task<CustomerDto> GetByIdAsync(Guid id, CancellationToken ct = default)
    {
        var customer = await customerRepository.GetByIdAsync(id, ct)
            ?? throw new NotFoundException($"Customer '{id}' was not found.");

        return ToDto(customer);
    }

    public async Task<CustomerDto> CreateAsync(CreateCustomerRequest request, CancellationToken ct = default)
    {
        await createValidator.ValidateAndThrowAsync(request, ct);

        var normalizedDocument = BrazilianDocument.Normalize(request.Document);
        if (await customerRepository.ExistsByDocumentAsync(normalizedDocument, excludeId: null, ct))
        {
            throw new ConflictException($"A customer with document '{normalizedDocument}' already exists.");
        }

        var customer = Customer.Create(
            request.Name,
            normalizedDocument,
            request.Email,
            request.Phone,
            request.City,
            request.State);

        await customerRepository.AddAsync(customer, ct);
        await unitOfWork.SaveChangesAsync(ct);

        return ToDto(customer);
    }

    public async Task<CustomerDto> UpdateAsync(Guid id, UpdateCustomerRequest request, CancellationToken ct = default)
    {
        await updateValidator.ValidateAndThrowAsync(request, ct);

        var customer = await customerRepository.GetByIdAsync(id, ct)
            ?? throw new NotFoundException($"Customer '{id}' was not found.");

        var normalizedDocument = BrazilianDocument.Normalize(request.Document);
        if (await customerRepository.ExistsByDocumentAsync(normalizedDocument, excludeId: id, ct))
        {
            throw new ConflictException($"A customer with document '{normalizedDocument}' already exists.");
        }

        customer.Update(
            request.Name,
            normalizedDocument,
            request.Email,
            request.Phone,
            request.City,
            request.State);

        await unitOfWork.SaveChangesAsync(ct);

        return ToDto(customer);
    }

    public async Task DeleteAsync(Guid id, CancellationToken ct = default)
    {
        var customer = await customerRepository.GetByIdAsync(id, ct)
            ?? throw new NotFoundException($"Customer '{id}' was not found.");

        customer.MarkAsDeleted(timeProvider.GetUtcNow().UtcDateTime);
        await unitOfWork.SaveChangesAsync(ct);
    }

    internal static CustomerDto ToDto(Customer customer) =>
        new(
            customer.Id,
            customer.Name,
            customer.Document,
            customer.Email,
            customer.Phone,
            customer.City,
            customer.State,
            customer.CreatedAt,
            customer.UpdatedAt);
}
