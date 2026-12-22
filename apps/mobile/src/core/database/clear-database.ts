import type { ISqliteDatabase } from './types';

export async function clearLocalDatabase(db: ISqliteDatabase): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM order_items');
    await db.runAsync('DELETE FROM orders');
    await db.runAsync('DELETE FROM customers');
    await db.runAsync('DELETE FROM products');
    await db.runAsync('DELETE FROM sync_meta');
  });
}

export async function clearCustomersTable(db: ISqliteDatabase): Promise<void> {
  await db.runAsync('DELETE FROM customers');
}

export async function clearProductsTable(db: ISqliteDatabase): Promise<void> {
  await db.runAsync('DELETE FROM products');
}

export async function countPendingOrFailedOrders(db: ISqliteDatabase): Promise<number> {
  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM orders WHERE sync_status IN ('pending', 'failed')`
  );
  return row?.count ?? 0;
}
