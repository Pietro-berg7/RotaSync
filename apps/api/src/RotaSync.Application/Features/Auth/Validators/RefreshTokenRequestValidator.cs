using FluentValidation;
using RotaSync.Application.Features.Auth.DTOs;

namespace RotaSync.Application.Features.Auth.Validators;

public sealed class RefreshTokenRequestValidator : AbstractValidator<RefreshTokenRequest>
{
    public RefreshTokenRequestValidator()
    {
        RuleFor(x => x.RefreshToken)
            .NotEmpty();

        RuleFor(x => x.DeviceName)
            .MaximumLength(120)
            .When(x => !string.IsNullOrEmpty(x.DeviceName));
    }
}
