import type { ISqliteDatabase } from '../types';

interface TableColumnInfo {
  name: string;
}

async function getTableColumns(db: ISqliteDatabase, tableName: string): Promise<Set<string>> {
  const columns = await db.getAllAsync<TableColumnInfo>(`PRAGMA table_info(${tableName})`);
  return new Set(columns.map((column) => column.name));
}

export async function applyMigration002(db: ISqliteDatabase): Promise<void> {
  const orderColumns = await getTableColumns(db, 'orders');

  if (!orderColumns.has('owner_user_id')) {
    await db.execAsync(`ALTER TABLE orders ADD COLUMN owner_user_id TEXT;`);
  }

  if (!orderColumns.has('last_error_code')) {
    await db.execAsync(`ALTER TABLE orders ADD COLUMN last_error_code TEXT;`);
  }

  const orderItemColumns = await getTableColumns(db, 'order_items');

  if (!orderItemColumns.has('product_sku')) {
    await db.execAsync(
      `ALTER TABLE order_items ADD COLUMN product_sku TEXT NOT NULL DEFAULT '';`
    );
  }

  await db.execAsync(
    `CREATE INDEX IF NOT EXISTS idx_orders_owner_sync ON orders (owner_user_id, sync_status, created_at_device);`
  );
}
