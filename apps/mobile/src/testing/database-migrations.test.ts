import {
  clearLocalDatabase,
  countPendingOrFailedOrders,
} from '@/core/database/clear-database';
import { runMigrations, SCHEMA_VERSION } from '@/core/database/migrations';

import {
  createInMemorySqliteDatabase,
  type InMemorySqliteDatabase,
} from './in-memory-sqlite';

describe('database migrations and helpers', () => {
  let db: InMemorySqliteDatabase;

  beforeEach(async () => {
    db = await createInMemorySqliteDatabase();
  });

  afterEach(() => {
    db?.close();
  });

  it('creates all 5 tables and is idempotent when run twice', async () => {
    await runMigrations(db);
    await runMigrations(db);

    const tables = await db.getAllAsync<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC`
    );

    expect(tables.map((t) => t.name)).toEqual([
      'customers',
      'order_items',
      'orders',
      'products',
      'sync_meta',
    ]);

    const schemaVersionRow = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM sync_meta WHERE key = ?`,
      ['schema_version']
    );

    expect(schemaVersionRow?.value).toBe(String(SCHEMA_VERSION));
  });

  it('allows deleting customers and products without breaking local orders or order_items', async () => {
    await runMigrations(db);
    await db.execAsync('PRAGMA foreign_keys = ON;');

    const now = '2026-12-22T15:00:00.000Z';

    await db.runAsync(
      `INSERT INTO customers (id, name, document, email, phone, city, state, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['cust-1', 'Cliente Alpha', '12345678000199', 'a@alpha.com', '11999999999', 'São Paulo', 'SP', now, now]
    );

    await db.runAsync(
      `INSERT INTO products (id, sku, name, price, stock_qty, is_active, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['prod-1', 'SKU-001', 'Produto Teste', 25.5, 100, 1, 1, now, now]
    );

    await db.runAsync(
      `INSERT INTO orders (id, client_request_id, server_id, server_number, customer_id, customer_name, notes, total, sync_status, server_status, last_error, created_at_device, synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['ord-1', 'req-1', null, null, 'cust-1', 'Cliente Alpha', null, 51, 'pending', null, null, now, null]
    );

    await db.runAsync(
      `INSERT INTO order_items (id, order_id, product_id, product_name, quantity, unit_price_snapshot, total)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['item-1', 'ord-1', 'prod-1', 'Produto Teste', 2, 25.5, 51]
    );

    await db.runAsync('DELETE FROM customers');
    await db.runAsync('DELETE FROM products');

    const order = await db.getFirstAsync<{ id: string; customer_id: string }>(
      `SELECT id, customer_id FROM orders WHERE id = ?`,
      ['ord-1']
    );
    const item = await db.getFirstAsync<{ id: string; product_id: string; quantity: number }>(
      `SELECT id, product_id, quantity FROM order_items WHERE id = ?`,
      ['item-1']
    );

    expect(order).toEqual({ id: 'ord-1', customer_id: 'cust-1' });
    expect(item).toEqual({ id: 'item-1', product_id: 'prod-1', quantity: 2 });
  });

  it('countPendingOrFailedOrders counts only pending and failed orders', async () => {
    await runMigrations(db);
    const now = '2026-12-22T15:00:00.000Z';

    const insertOrder = (id: string, reqId: string, syncStatus: string) =>
      db.runAsync(
        `INSERT INTO orders (id, client_request_id, server_id, server_number, customer_id, customer_name, notes, total, sync_status, server_status, last_error, created_at_device, synced_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, reqId, null, null, 'cust-1', 'Cliente', null, 10, syncStatus, null, null, now, null]
      );

    await insertOrder('o-1', 'r-1', 'pending');
    await insertOrder('o-2', 'r-2', 'failed');
    await insertOrder('o-3', 'r-3', 'synced');
    await insertOrder('o-4', 'r-4', 'pending');

    await expect(countPendingOrFailedOrders(db)).resolves.toBe(3);
  });

  it('clearLocalDatabase empties all 5 tables while preserving the schema', async () => {
    await runMigrations(db);
    const now = '2026-12-22T15:00:00.000Z';

    await db.runAsync(
      `INSERT INTO customers (id, name, document, email, phone, city, state, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['cust-1', 'Cliente', '111', null, null, null, null, now, now]
    );
    await db.runAsync(
      `INSERT INTO products (id, sku, name, price, stock_qty, is_active, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['prod-1', 'SKU-1', 'Produto', 10, 5, 1, 0, now, now]
    );
    await db.runAsync(
      `INSERT INTO orders (id, client_request_id, server_id, server_number, customer_id, customer_name, notes, total, sync_status, server_status, last_error, created_at_device, synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['ord-1', 'req-1', null, null, 'cust-1', 'Cliente', null, 10, 'pending', null, null, now, null]
    );
    await db.runAsync(
      `INSERT INTO order_items (id, order_id, product_id, product_name, quantity, unit_price_snapshot, total)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['item-1', 'ord-1', 'prod-1', 'Produto', 1, 10, 10]
    );

    await clearLocalDatabase(db);

    for (const table of ['customers', 'products', 'orders', 'order_items', 'sync_meta']) {
      const row = await db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) AS count FROM ${table}`
      );
      expect(row?.count).toBe(0);
    }

    const tables = await db.getAllAsync<{ name: string }>(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC`
    );
    expect(tables).toHaveLength(5);
  });

  it('rolls back withTransactionAsync cleanly when task throws', async () => {
    await runMigrations(db);
    const now = '2026-12-22T15:00:00.000Z';

    await db.runAsync(
      `INSERT INTO customers (id, name, document, email, phone, city, state, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['cust-existing', 'Existente', '999', null, null, null, null, now, now]
    );

    await expect(
      db.withTransactionAsync(async () => {
        await db.runAsync('DELETE FROM customers');
        await db.runAsync(
          `INSERT INTO customers (id, name, document, email, phone, city, state, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ['cust-temp', 'Temporário', '888', null, null, null, null, now, now]
        );
        throw new Error('simulated failure');
      })
    ).rejects.toThrow('simulated failure');

    const customers = await db.getAllAsync<{ id: string }>(
      `SELECT id FROM customers ORDER BY id ASC`
    );
    expect(customers).toEqual([{ id: 'cust-existing' }]);
  });
});
