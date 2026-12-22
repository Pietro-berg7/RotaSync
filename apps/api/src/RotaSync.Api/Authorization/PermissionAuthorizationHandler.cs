using System.Security.Claims;
using Microsoft.AspNetCore.Authorization;
using RotaSync.Application.Common.Abstractions.Persistence;
using RotaSync.Domain.Users.Enums;

namespace RotaSync.Api.Authorization;

public sealed class PermissionAuthorizationHandler(
    IUserRepository userRepository,
    IHttpContextAccessor httpContextAccessor) : AuthorizationHandler<PermissionRequirement>
{
    protected override async Task HandleRequirementAsync(
        AuthorizationHandlerContext context,
        PermissionRequirement requirement)
    {
        var userIdValue = context.User.FindFirstValue("sub")
            ?? context.User.FindFirstValue(ClaimTypes.NameIdentifier);

        if (!Guid.TryParse(userIdValue, out var userId))
        {
            context.Fail();
            return;
        }

        var ct = httpContextAccessor.HttpContext?.RequestAborted ?? CancellationToken.None;
        var user = await userRepository.GetByIdAsync(userId, ct);

        if (user is null || !user.IsActive)
        {
            context.Fail();
            return;
        }

        if (user.Role == UserRole.Admin)
        {
            context.Succeed(requirement);
            return;
        }

        if (user.Role == UserRole.Seller && user.Permissions.Allows(requirement.Resource, requirement.Action))
        {
            context.Succeed(requirement);
        }
    }
}
