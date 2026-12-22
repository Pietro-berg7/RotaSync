using FluentValidation;
using RotaSync.Application.Features.Sellers.DTOs;

namespace RotaSync.Application.Features.Sellers.Validators;

public sealed class CreateSellerRequestValidator : AbstractValidator<CreateSellerRequest>
{
    public CreateSellerRequestValidator()
    {
        RuleFor(x => x.Name)
            .NotEmpty()
            .MaximumLength(120);

        RuleFor(x => x.Email)
            .NotEmpty()
            .EmailAddress()
            .MaximumLength(160);

        RuleFor(x => x.Password)
            .NotEmpty()
            .MinimumLength(6)
            .MaximumLength(100);
    }
}

public sealed class UpdateSellerRequestValidator : AbstractValidator<UpdateSellerRequest>
{
    public UpdateSellerRequestValidator()
    {
        RuleFor(x => x.Name)
            .NotEmpty()
            .MaximumLength(120);

        RuleFor(x => x.Email)
            .NotEmpty()
            .EmailAddress()
            .MaximumLength(160);

        When(x => !string.IsNullOrWhiteSpace(x.Password), () =>
        {
            RuleFor(x => x.Password!)
                .MinimumLength(6)
                .MaximumLength(100);
        });

        When(x => x.Permissions is not null, () =>
        {
            RuleFor(x => x.Permissions!.Orders)
                .NotNull()
                .WithName("Permissions.Orders");

            RuleFor(x => x.Permissions!.Products)
                .NotNull()
                .WithName("Permissions.Products");

            RuleFor(x => x.Permissions!.Customers)
                .NotNull()
                .WithName("Permissions.Customers");

            RuleFor(x => x.Permissions!)
                .Custom((permissions, context) =>
                {
                    if (permissions.Orders is null || permissions.Products is null || permissions.Customers is null)
                    {
                        return;
                    }

                    foreach (var violation in permissions.ToDomain().GetDependencyViolations())
                    {
                        context.AddFailure("Permissions", violation);
                    }
                });
        });
    }
}

public sealed class SellerQueryValidator : AbstractValidator<SellerQuery>
{
    public SellerQueryValidator()
    {
        RuleFor(x => x.Page)
            .GreaterThanOrEqualTo(1);

        RuleFor(x => x.PageSize)
            .InclusiveBetween(1, 100);
    }
}
