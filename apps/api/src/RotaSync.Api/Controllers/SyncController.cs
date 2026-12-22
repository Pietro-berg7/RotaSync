using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using RotaSync.Api.Authorization;
using RotaSync.Application.Features.Sync;
using RotaSync.Application.Features.Sync.DTOs;

namespace RotaSync.Api.Controllers;

[ApiController]
[Route("api/sync")]
public sealed class SyncController : ControllerBase
{
    private readonly ISyncService _syncService;

    public SyncController(ISyncService syncService)
    {
        _syncService = syncService;
    }

    [HttpGet("snapshot")]
    [Authorize(Policy = AuthorizationPolicies.SellerOrAdmin)]
    [ProducesResponseType(typeof(CatalogSnapshotDto), StatusCodes.Status200OK)]
    [ProducesResponseType(typeof(ProblemDetails), StatusCodes.Status401Unauthorized)]
    public async Task<ActionResult<CatalogSnapshotDto>> GetSnapshot(
        CancellationToken cancellationToken = default)
    {
        var snapshot = await _syncService.GetSnapshotAsync(cancellationToken);
        return Ok(snapshot);
    }
}
