using RotaSync.Application.Features.Sync.DTOs;

namespace RotaSync.Application.Features.Sync;

public interface ISyncService
{
    Task<CatalogSnapshotDto> GetSnapshotAsync(CancellationToken ct = default);
}
