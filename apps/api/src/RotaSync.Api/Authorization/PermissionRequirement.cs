using Microsoft.AspNetCore.Authorization;

namespace RotaSync.Api.Authorization;

public sealed class PermissionRequirement(string resource, string action) : IAuthorizationRequirement
{
    public string Resource { get; } = resource;
    public string Action { get; } = action;
}
