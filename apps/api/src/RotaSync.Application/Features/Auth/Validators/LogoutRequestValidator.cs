using FluentValidation;
using RotaSync.Application.Features.Auth.DTOs;

namespace RotaSync.Application.Features.Auth.Validators;

public sealed class LogoutRequestValidator : AbstractValidator<LogoutRequest>
{
    public LogoutRequestValidator()
    {
        RuleFor(x => x.RefreshToken)
            .NotEmpty();
    }
}
