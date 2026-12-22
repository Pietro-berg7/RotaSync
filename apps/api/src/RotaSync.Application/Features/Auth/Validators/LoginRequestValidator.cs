using FluentValidation;
using RotaSync.Application.Features.Auth.DTOs;

namespace RotaSync.Application.Features.Auth.Validators;

public sealed class LoginRequestValidator : AbstractValidator<LoginRequest>
{
    public LoginRequestValidator()
    {
        RuleFor(x => x.Email)
            .NotEmpty()
            .EmailAddress()
            .MaximumLength(160);

        RuleFor(x => x.Password)
            .NotEmpty();

        RuleFor(x => x.DeviceName)
            .MaximumLength(120)
            .When(x => !string.IsNullOrEmpty(x.DeviceName));
    }
}
