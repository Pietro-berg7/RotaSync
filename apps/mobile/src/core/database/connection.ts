import * as SQLite from 'expo-sqlite';

import { runMigrations } from './migrations';
import type { ISqliteDatabase, SqlBindParams } from './types';

export const DATABASE_NAME = 'rotasync.db';

function wrapExpoDatabase(expoDb: SQLite.SQLiteDatabase): ISqliteDatabase {
  return {
    async execAsync(sql: string): Promise<void> {
      await expoDb.execAsync(sql);
    },
    async runAsync(sql: string, params: SqlBindParams = []): Promise<{ changes: number }> {
      const result = await expoDb.runAsync(sql, params);
      return { changes: result.changes };
    },
    async getAllAsync<T>(sql: string, params: SqlBindParams = []): Promise<T[]> {
      return expoDb.getAllAsync<T>(sql, params);
    },
    async getFirstAsync<T>(sql: string, params: SqlBindParams = []): Promise<T | null> {
      return expoDb.getFirstAsync<T>(sql, params);
    },
    async withTransactionAsync(task: () => Promise<void>): Promise<void> {
      await expoDb.withTransactionAsync(task);
    },
  };
}

export async function openAppDatabase(): Promise<ISqliteDatabase> {
  const expoDb = await SQLite.openDatabaseAsync(DATABASE_NAME);
  const db = wrapExpoDatabase(expoDb);
  await runMigrations(db);
  return db;
}
