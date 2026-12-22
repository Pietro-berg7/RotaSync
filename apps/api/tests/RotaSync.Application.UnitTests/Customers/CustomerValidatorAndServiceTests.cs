using FluentAssertions;
using FluentValidation;
using Moq;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Application.Features.Customers;
using RotaSync.Application.Features.Customers.DTOs;
using RotaSync.Application.Features.Customers.Validators;
using RotaSync.Application.UnitTests.Common;
using RotaSync.Domain.Common.Exceptions;
using RotaSync.Domain.Customers.Entities;

namespace RotaSync.Application.UnitTests.Customers;

public class CustomerValidatorAndServiceTests
{
    private readonly Mock<ICustomerRepository> _customerRepository = new();
    private readonly Mock<IUnitOfWork> _unitOfWork = new();
    private readonly MutableTimeProvider _timeProvider = new(new DateTimeOffset(2026, 12, 22, 10, 0, 0, TimeSpan.Zero));
    private readonly CreateCustomerRequestValidator _createValidator = new();
    private readonly UpdateCustomerRequestValidator _updateValidator = new();
    private readonly CustomerService _sut;

    public CustomerValidatorAndServiceTests()
    {
        _sut = new CustomerService(
            _customerRepository.Object,
            _unitOfWork.Object,
            _timeProvider,
            _createValidator,
            _updateValidator);
    }

    [Fact]
    public void CreateValidator_ShouldRejectInvalidDocumentEmailUfAndOversizedFields()
    {
        var request = new CreateCustomerRequest(
            new string('A', 151),
            "123.456.789-00",
            "not-an-email",
            new string('9', 31),
            new string('C', 101),
            "XX");

        var result = _createValidator.Validate(request);

        result.IsValid.Should().BeFalse();
        result.Errors.Select(e => e.PropertyName).Should().Contain(
            ["Name", "Document", "Email", "Phone", "City", "State"]);
    }

    [Fact]
    public async Task CreateAsync_ShouldNormalizeDocumentAndPersist()
    {
        var request = new CreateCustomerRequest("Mercado Sul", "11.222.333/0001-81", "contato@mercadosul.com", "51999999999", "Porto Alegre", "rs");
        _customerRepository.Setup(r => r.ExistsByDocumentAsync("11222333000181", null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(false);

        var result = await _sut.CreateAsync(request);

        result.Document.Should().Be("11222333000181");
        result.State.Should().Be("RS");
        _customerRepository.Verify(r => r.AddAsync(It.Is<Customer>(c => c.Document == "11222333000181"), It.IsAny<CancellationToken>()), Times.Once);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Fact]
    public async Task CreateAsync_WhenDocumentAlreadyExists_ShouldThrowConflictException()
    {
        var request = new CreateCustomerRequest("Mercado Sul", "529.982.247-25");
        _customerRepository.Setup(r => r.ExistsByDocumentAsync("52998224725", null, It.IsAny<CancellationToken>()))
            .ReturnsAsync(true);

        var act = () => _sut.CreateAsync(request);

        await act.Should().ThrowAsync<ConflictException>();
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Never);
    }

    [Fact]
    public async Task CreateAsync_WithInvalidRequest_ShouldThrowValidationException()
    {
        var request = new CreateCustomerRequest("", "invalid");

        var act = () => _sut.CreateAsync(request);

        await act.Should().ThrowAsync<ValidationException>();
    }

    [Fact]
    public async Task UpdateAsync_WhenCustomerDoesNotExist_ShouldThrowNotFoundException()
    {
        var id = Guid.NewGuid();
        var request = new UpdateCustomerRequest("Atualizado", "52998224725");
        _customerRepository.Setup(r => r.GetByIdAsync(id, It.IsAny<CancellationToken>()))
            .ReturnsAsync((Customer?)null);

        var act = () => _sut.UpdateAsync(id, request);

        await act.Should().ThrowAsync<NotFoundException>();
    }

    [Fact]
    public async Task DeleteAsync_ShouldMarkCustomerAsDeletedUsingTimeProvider()
    {
        var customer = Customer.Create("Cliente A", "52998224725", null, null, null, null);
        _customerRepository.Setup(r => r.GetByIdAsync(customer.Id, It.IsAny<CancellationToken>()))
            .ReturnsAsync(customer);

        await _sut.DeleteAsync(customer.Id);

        customer.IsDeleted.Should().BeTrue();
        customer.UpdatedAt.Should().Be(_timeProvider.GetUtcNow().UtcDateTime);
        _unitOfWork.Verify(u => u.SaveChangesAsync(It.IsAny<CancellationToken>()), Times.Once);
    }

    [Theory]
    [InlineData(0, 20)]
    [InlineData(1, 0)]
    [InlineData(1, 101)]
    public async Task GetPagedAsync_WithInvalidPagination_ShouldThrowDomainException(int page, int pageSize)
    {
        var act = () => _sut.GetPagedAsync(null, page, pageSize);

        await act.Should().ThrowAsync<DomainException>();
    }
}
