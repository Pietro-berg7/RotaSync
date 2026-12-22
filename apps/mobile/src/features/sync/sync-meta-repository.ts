import type { ISqliteDatabase } from '@/core/database/types';

export const LAST_CATALOG_SYNC_KEY = 'last_catalog_sync_at';

export class SyncMetaRepository {
  constructor(private readonly db: ISqliteDatabase) {}

  async getLastCatalogSyncAt(): Promise<string | null> {
    const row = await this.db.getFirstAsync<{ value: string }>(
      `SELECT value FROM sync_meta WHERE key = ?`,
      [LAST_CATALOG_SYNC_KEY]
    );
    return row?.value ?? null;
  }

  async setLastCatalogSyncAt(serverTime: string, updatedAt?: string): Promise<void> {
    const timestamp = updatedAt ?? new Date().toISOString();
    await this.db.runAsync(
      `INSERT OR REPLACE INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?)`,
      [LAST_CATALOG_SYNC_KEY, serverTime, timestamp]
    );
  }
}
