jest.mock('@/features/sync/sync-api', () => ({
  fetchCatalogSnapshot: jest.fn(),
}));

import { runMigrations } from '@/core/database/migrations';
import { CustomerRepository } from '@/features/customers/customer-repository';
import { ProductRepository } from '@/features/products/product-repository';
import { CatalogSyncService } from '@/features/sync/catalog-sync-service';
import {
  LAST_CATALOG_SYNC_KEY,
  SyncMetaRepository,
} from '@/features/sync/sync-meta-repository';
import type { CatalogSnapshotResponse } from '@/features/sync/types';

import {
  createInMemorySqliteDatabase,
  type InMemorySqliteDatabase,
} from './in-memory-sqlite';

const PREVIOUS_SYNC_TIME = '2026-12-21T10:00:00.000Z';
const NEW_SYNC_TIME = '2026-12-22T15:30:00.000Z';

async function seedExistingCatalog(db: InMemorySqliteDatabase): Promise<void> {
  await db.runAsync(
    `INSERT INTO customers (id, name, document, email, phone, city, state, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'cust-old-1',
      'Mercado Antigo',
      '11222333000181',
      'contato@antigo.com',
      '11999990000',
      'São Paulo',
      'SP',
      PREVIOUS_SYNC_TIME,
      PREVIOUS_SYNC_TIME,
    ]
  );

  await db.runAsync(
    `INSERT INTO products (id, sku, name, price, stock_qty, is_active, version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      'prod-old-1',
      'SKU-OLD-1',
      'Produto Antigo',
      19.9,
      50,
      1,
      1,
      PREVIOUS_SYNC_TIME,
      PREVIOUS_SYNC_TIME,
    ]
  );

  await db.runAsync(
    `INSERT OR REPLACE INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?)`,
    [LAST_CATALOG_SYNC_KEY, PREVIOUS_SYNC_TIME, PREVIOUS_SYNC_TIME]
  );
}

function buildNewSnapshot(): CatalogSnapshotResponse {
  return {
    customers: [
      {
        id: 'cust-new-1',
        name: 'Padaria Central',
        document: '99888777000166',
        email: 'padaria@central.com',
        phone: '11988887777',
        city: 'Campinas',
        state: 'SP',
        createdAt: NEW_SYNC_TIME,
        updatedAt: NEW_SYNC_TIME,
      },
      {
        id: 'cust-new-2',
        name: 'Empório Norte',
        document: '55444333000122',
        email: null,
        phone: null,
        city: 'Curitiba',
        state: 'PR',
        createdAt: NEW_SYNC_TIME,
        updatedAt: NEW_SYNC_TIME,
      },
    ],
    products: [
      {
        id: 'prod-new-1',
        sku: 'SKU-NEW-1',
        name: 'Café Torrado 500g',
        price: 24.5,
        stockQty: 120,
        isActive: true,
        version: 3,
        createdAt: NEW_SYNC_TIME,
        updatedAt: NEW_SYNC_TIME,
      },
    ],
    serverTime: NEW_SYNC_TIME,
  };
}

describe('CatalogSyncService', () => {
  let db: InMemorySqliteDatabase;

  beforeEach(async () => {
    db = await createInMemorySqliteDatabase();
    await runMigrations(db);
    await seedExistingCatalog(db);
  });

  afterEach(() => {
    db?.close();
  });

  it('replaces previous customers and products and updates last_catalog_sync_at with serverTime', async () => {
    const snapshot = buildNewSnapshot();
    const service = new CatalogSyncService({
      db,
      fetchSnapshot: async () => snapshot,
    });

    const result = await service.syncCatalog();

    expect(result).toEqual({
      customersCount: 2,
      productsCount: 1,
      serverTime: NEW_SYNC_TIME,
    });

    const customerRepo = new CustomerRepository(db);
    const productRepo = new ProductRepository(db);
    const metaRepo = new SyncMetaRepository(db);

    const customers = await customerRepo.findAll();
    const products = await productRepo.findAll();
    const lastSyncAt = await metaRepo.getLastCatalogSyncAt();

    expect(customers.map((c) => c.id)).toEqual(['cust-new-2', 'cust-new-1']);
    expect(products).toEqual([
      {
        id: 'prod-new-1',
        sku: 'SKU-NEW-1',
        name: 'Café Torrado 500g',
        price: 24.5,
        stockQty: 120,
        isActive: true,
        version: 3,
        createdAt: NEW_SYNC_TIME,
        updatedAt: NEW_SYNC_TIME,
      },
    ]);
    expect(lastSyncAt).toBe(NEW_SYNC_TIME);
  });

  it('rolls back customers, products, and last_catalog_sync_at when a failure occurs mid-transaction', async () => {
    let faultDb: InMemorySqliteDatabase | null = null;
    let faultArmed = false;
    try {
      faultDb = await createInMemorySqliteDatabase({
        beforeRunAsync: (sql) => {
          if (faultArmed && sql.includes('INSERT INTO products')) {
            throw new Error('simulated mid-transaction failure on products');
          }
        },
      });
      await runMigrations(faultDb);
      await seedExistingCatalog(faultDb);
      faultArmed = true;

      const service = new CatalogSyncService({
        db: faultDb,
        fetchSnapshot: async () => buildNewSnapshot(),
      });

      await expect(service.syncCatalog()).rejects.toThrow(
        'simulated mid-transaction failure on products'
      );

      const customerRepo = new CustomerRepository(faultDb);
      const productRepo = new ProductRepository(faultDb);
      const metaRepo = new SyncMetaRepository(faultDb);

      const customers = await customerRepo.findAll();
      const products = await productRepo.findAll();
      const lastSyncAt = await metaRepo.getLastCatalogSyncAt();

      expect(customers.map((c) => c.id)).toEqual(['cust-old-1']);
      expect(products.map((p) => p.id)).toEqual(['prod-old-1']);
      expect(lastSyncAt).toBe(PREVIOUS_SYNC_TIME);
    } finally {
      faultDb?.close();
    }
  });

  it('preserves local orders and order_items when referenced customer and product disappear from snapshot', async () => {
    await db.execAsync('PRAGMA foreign_keys = ON;');

    await db.runAsync(
      `INSERT INTO orders (id, client_request_id, server_id, server_number, customer_id, customer_name, notes, total, sync_status, server_status, last_error, created_at_device, synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'ord-1',
        'req-1',
        null,
        null,
        'cust-old-1',
        'Mercado Antigo',
        'Entregar pela manhã',
        39.8,
        'pending',
        null,
        null,
        PREVIOUS_SYNC_TIME,
        null,
      ]
    );

    await db.runAsync(
      `INSERT INTO order_items (id, order_id, product_id, product_name, quantity, unit_price_snapshot, total)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['item-1', 'ord-1', 'prod-old-1', 'Produto Antigo', 2, 19.9, 39.8]
    );

    const service = new CatalogSyncService({
      db,
      fetchSnapshot: async () => buildNewSnapshot(),
    });

    await service.syncCatalog();

    const customers = await new CustomerRepository(db).findAll();
    const products = await new ProductRepository(db).findAll();
    expect(customers.map((c) => c.id)).not.toContain('cust-old-1');
    expect(products.map((p) => p.id)).not.toContain('prod-old-1');

    const orders = await db.getAllAsync<{
      id: string;
      customer_id: string;
      customer_name: string;
      total: number;
      sync_status: string;
    }>(`SELECT id, customer_id, customer_name, total, sync_status FROM orders`);

    const items = await db.getAllAsync<{
      id: string;
      order_id: string;
      product_id: string;
      quantity: number;
      total: number;
    }>(`SELECT id, order_id, product_id, quantity, total FROM order_items`);

    expect(orders).toEqual([
      {
        id: 'ord-1',
        customer_id: 'cust-old-1',
        customer_name: 'Mercado Antigo',
        total: 39.8,
        sync_status: 'pending',
      },
    ]);
    expect(items).toEqual([
      {
        id: 'item-1',
        order_id: 'ord-1',
        product_id: 'prod-old-1',
        quantity: 2,
        total: 39.8,
      },
    ]);
  });

  it('rejects an invalid snapshot missing serverTime without modifying the database', async () => {
    const invalidSnapshot = {
      ...buildNewSnapshot(),
      serverTime: '',
    };

    const service = new CatalogSyncService({
      db,
      fetchSnapshot: async () => invalidSnapshot,
    });

    await expect(service.syncCatalog()).rejects.toThrow(/serverTime/i);

    const customers = await new CustomerRepository(db).findAll();
    const products = await new ProductRepository(db).findAll();
    const lastSyncAt = await new SyncMetaRepository(db).getLastCatalogSyncAt();

    expect(customers.map((c) => c.id)).toEqual(['cust-old-1']);
    expect(products.map((p) => p.id)).toEqual(['prod-old-1']);
    expect(lastSyncAt).toBe(PREVIOUS_SYNC_TIME);
  });

  it('coalesces concurrent syncCatalog calls so they share a single execution', async () => {
    const fetchSnapshot = jest.fn(async () => buildNewSnapshot());
    const service = new CatalogSyncService({ db, fetchSnapshot });

    const [first, second] = await Promise.all([
      service.syncCatalog(),
      service.syncCatalog(),
    ]);

    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
    expect(first).toEqual(second);
    expect(service.isSyncing).toBe(false);
  });
});
