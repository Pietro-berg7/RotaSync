using FluentValidation;
using RotaSync.Application.Features.Customers.DTOs;
using RotaSync.Domain.Customers.Validation;

namespace RotaSync.Application.Features.Customers.Validators;

public sealed class CreateCustomerRequestValidator : AbstractValidator<CreateCustomerRequest>
{
    public CreateCustomerRequestValidator()
    {
        RuleFor(x => x.Name)
            .NotEmpty()
            .MaximumLength(150);

        RuleFor(x => x.Document)
            .NotEmpty()
            .Must(BrazilianDocument.IsValid)
            .WithMessage("Document must be a valid CPF or CNPJ.");

        RuleFor(x => x.Email)
            .EmailAddress()
            .MaximumLength(160)
            .When(x => !string.IsNullOrWhiteSpace(x.Email));

        RuleFor(x => x.Phone)
            .MaximumLength(30)
            .When(x => !string.IsNullOrWhiteSpace(x.Phone));

        RuleFor(x => x.City)
            .MaximumLength(100)
            .When(x => !string.IsNullOrWhiteSpace(x.City));

        RuleFor(x => x.State)
            .Must(BrazilianStates.IsValid)
            .WithMessage("State must be a valid Brazilian UF.")
            .When(x => !string.IsNullOrWhiteSpace(x.State));
    }
}

public sealed class UpdateCustomerRequestValidator : AbstractValidator<UpdateCustomerRequest>
{
    public UpdateCustomerRequestValidator()
    {
        RuleFor(x => x.Name)
            .NotEmpty()
            .MaximumLength(150);

        RuleFor(x => x.Document)
            .NotEmpty()
            .Must(BrazilianDocument.IsValid)
            .WithMessage("Document must be a valid CPF or CNPJ.");

        RuleFor(x => x.Email)
            .EmailAddress()
            .MaximumLength(160)
            .When(x => !string.IsNullOrWhiteSpace(x.Email));

        RuleFor(x => x.Phone)
            .MaximumLength(30)
            .When(x => !string.IsNullOrWhiteSpace(x.Phone));

        RuleFor(x => x.City)
            .MaximumLength(100)
            .When(x => !string.IsNullOrWhiteSpace(x.City));

        RuleFor(x => x.State)
            .Must(BrazilianStates.IsValid)
            .WithMessage("State must be a valid Brazilian UF.")
            .When(x => !string.IsNullOrWhiteSpace(x.State));
    }
}
