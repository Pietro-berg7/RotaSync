import type { ISqliteDatabase } from '../types';
import { INITIAL_SCHEMA_SQL } from './001-initial-schema';
import { applyMigration002 } from './002-orders-sync-columns';

export const SCHEMA_VERSION = 2;

export async function runMigrations(db: ISqliteDatabase): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.execAsync(INITIAL_SCHEMA_SQL);

    const versionRow = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM sync_meta WHERE key = ?`,
      ['schema_version']
    );
    const currentVersion = versionRow ? Number.parseInt(versionRow.value, 10) : 0;

    if (!Number.isFinite(currentVersion) || currentVersion < 2) {
      await applyMigration002(db);
    }

    await db.runAsync(
      `INSERT OR REPLACE INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?)`,
      ['schema_version', String(SCHEMA_VERSION), new Date().toISOString()]
    );
  });
}
