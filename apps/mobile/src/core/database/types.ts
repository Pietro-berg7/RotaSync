export type SqlBindParams = (string | number | null)[];

export interface ISqliteDatabase {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params?: SqlBindParams): Promise<{ changes: number }>;
  getAllAsync<T>(sql: string, params?: SqlBindParams): Promise<T[]>;
  getFirstAsync<T>(sql: string, params?: SqlBindParams): Promise<T | null>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}
