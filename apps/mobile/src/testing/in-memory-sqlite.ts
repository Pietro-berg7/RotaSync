import type { Database, SqlJsStatic, SqlValue } from 'sql.js';
// Use the asm.js build in Jest: sql-wasm hits SQLITE_CANTOPEN inside jest-expo's VM realm.
// eslint-disable-next-line @typescript-eslint/no-var-requires
const initSqlJs = require('sql.js/dist/sql-asm.js') as () => Promise<SqlJsStatic>;

import type { ISqliteDatabase, SqlBindParams } from '@/core/database/types';

export interface InMemorySqliteOptions {
  beforeRunAsync?: (sql: string, params: SqlBindParams) => void | Promise<void>;
}

export interface InMemorySqliteDatabase extends ISqliteDatabase {
  close(): void;
}

export async function createInMemorySqliteDatabase(
  options: InMemorySqliteOptions = {}
): Promise<InMemorySqliteDatabase> {
  const SQL = await initSqlJs();
  const rawDb: Database = new SQL.Database();
  let inTransaction = false;

  const normalizeParams = (params?: SqlBindParams): SqlValue[] => params ?? [];

  const getAllRows = <T>(sql: string, params?: SqlBindParams): T[] => {
    const stmt = rawDb.prepare(sql);
    try {
      const bindParams = normalizeParams(params);
      if (bindParams.length > 0) {
        stmt.bind(bindParams);
      }
      const rows: T[] = [];
      while (stmt.step()) {
        rows.push(stmt.getAsObject() as T);
      }
      return rows;
    } finally {
      stmt.free();
    }
  };

  return {
    async execAsync(sql: string): Promise<void> {
      rawDb.exec(sql);
    },

    async runAsync(sql: string, params: SqlBindParams = []): Promise<{ changes: number }> {
      if (options.beforeRunAsync) {
        await options.beforeRunAsync(sql, params);
      }
      rawDb.run(sql, normalizeParams(params));
      return { changes: rawDb.getRowsModified() };
    },

    async getAllAsync<T>(sql: string, params?: SqlBindParams): Promise<T[]> {
      return getAllRows<T>(sql, params);
    },

    async getFirstAsync<T>(sql: string, params?: SqlBindParams): Promise<T | null> {
      const rows = getAllRows<T>(sql, params);
      return rows.length > 0 ? rows[0] : null;
    },

    async withTransactionAsync(task: () => Promise<void>): Promise<void> {
      if (inTransaction) {
        await task();
        return;
      }

      inTransaction = true;
      rawDb.exec('BEGIN TRANSACTION');
      try {
        await task();
        rawDb.exec('COMMIT');
      } catch (error) {
        try {
          rawDb.exec('ROLLBACK');
        } catch {
          // Ignore rollback failure if SQLite already rolled back the transaction.
        }
        throw error;
      } finally {
        inTransaction = false;
      }
    },

    close(): void {
      rawDb.close();
    },
  };
}
