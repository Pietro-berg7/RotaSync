import type { ISqliteDatabase } from '../types';
import { INITIAL_SCHEMA_SQL } from './001-initial-schema';

export const SCHEMA_VERSION = 1;

export async function runMigrations(db: ISqliteDatabase): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.execAsync(INITIAL_SCHEMA_SQL);
    await db.runAsync(
      `INSERT OR REPLACE INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?)`,
      ['schema_version', String(SCHEMA_VERSION), new Date().toISOString()]
    );
  });
}
