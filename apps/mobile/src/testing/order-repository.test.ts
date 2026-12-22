import { INITIAL_SCHEMA_SQL } from '@/core/database/migrations/001-initial-schema';
import { runMigrations, SCHEMA_VERSION } from '@/core/database/migrations';
import { OrderRepository } from '@/features/orders/order-repository';
import type { ServerOrderDto } from '@/features/orders/types';
import {
  calculateItemTotal,
  calculateOrderTotal,
} from '@/features/orders/utils/calculate-order-total';

import {
  createInMemorySqliteDatabase,
  type InMemorySqliteDatabase,
} from './in-memory-sqlite';

function makeServerOrder(overrides: Partial<ServerOrderDto> = {}): ServerOrderDto {
  return {
    id: 'srv-1',
    number: 1001,
    clientRequestId: 'req-srv-1',
    customerId: 'cust-1',
    customerName: 'Cliente Alpha',
    sellerId: 'user-1',
    sellerName: 'Vendedor 1',
    status: 'Approved',
    notes: null,
    total: 30,
    createdAtDevice: '2026-12-22T12:00:00.000Z',
    syncedAt: '2026-12-22T12:05:00.000Z',
    version: 1,
    items: [
      {
        id: 'srv-item-1',
        productId: 'prod-1',
        productSku: 'SKU-001',
        productName: 'Produto A',
        quantity: 2,
        unitPrice: 12.5,
        total: 25,
      },
      {
        id: 'srv-item-2',
        productId: 'prod-2',
        productSku: 'SKU-002',
        productName: 'Produto B',
        quantity: 1,
        unitPrice: 5,
        total: 5,
      },
    ],
    ...overrides,
  };
}

describe('calculateOrderTotal', () => {
  it('uses integer cents math for exact totals', () => {
    expect(calculateItemTotal(12.5, 2)).toBe(25);
    expect(calculateItemTotal(0.1, 3)).toBe(0.3);
    expect(
      calculateOrderTotal([
        { unitPriceSnapshot: 12.5, quantity: 2 },
        { unitPriceSnapshot: 5.0, quantity: 1 },
      ])
    ).toBe(30);
  });
});

describe('migration v1 -> v2', () => {
  let db: InMemorySqliteDatabase;

  beforeEach(async () => {
    db = await createInMemorySqliteDatabase();
  });

  afterEach(() => {
    db?.close();
  });

  it('preserves existing rows across all tables and is idempotent', async () => {
    const now = '2026-12-22T10:00:00.000Z';

    await db.execAsync(INITIAL_SCHEMA_SQL);
    await db.runAsync(
      `INSERT INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?)`,
      ['schema_version', '1', now]
    );
    await db.runAsync(
      `INSERT INTO sync_meta (key, value, updated_at) VALUES (?, ?, ?)`,
      ['customers_last_sync', now, now]
    );
    await db.runAsync(
      `INSERT INTO customers (id, name, document, email, phone, city, state, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['cust-1', 'Cliente Alpha', '12345678000199', 'a@alpha.com', '11999999999', 'SP', 'SP', now, now]
    );
    await db.runAsync(
      `INSERT INTO products (id, sku, name, price, stock_qty, is_active, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['prod-1', 'SKU-001', 'Produto A', 12.5, 10, 1, 1, now, now]
    );
    await db.runAsync(
      `INSERT INTO orders (id, client_request_id, server_id, server_number, customer_id, customer_name, notes, total, sync_status, server_status, last_error, created_at_device, synced_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['ord-1', 'req-1', null, null, 'cust-1', 'Cliente Alpha', 'Obs', 25, 'pending', null, null, now, null]
    );
    await db.runAsync(
      `INSERT INTO order_items (id, order_id, product_id, product_name, quantity, unit_price_snapshot, total)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ['item-1', 'ord-1', 'prod-1', 'Produto A', 2, 12.5, 25]
    );

    await runMigrations(db);
    await runMigrations(db);

    expect(SCHEMA_VERSION).toBe(2);

    const versionRow = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM sync_meta WHERE key = ?`,
      ['schema_version']
    );
    expect(versionRow?.value).toBe('2');

    const customersSync = await db.getFirstAsync<{ value: string }>(
      `SELECT value FROM sync_meta WHERE key = ?`,
      ['customers_last_sync']
    );
    expect(customersSync?.value).toBe(now);

    expect(await db.getAllAsync(`SELECT id FROM customers`)).toEqual([{ id: 'cust-1' }]);
    expect(await db.getAllAsync(`SELECT id FROM products`)).toEqual([{ id: 'prod-1' }]);
    expect(await db.getFirstAsync<{ id: string; owner_user_id: string | null; last_error_code: string | null }>(
      `SELECT id, owner_user_id, last_error_code FROM orders WHERE id = ?`,
      ['ord-1']
    )).toEqual({ id: 'ord-1', owner_user_id: null, last_error_code: null });
    expect(await db.getFirstAsync<{ id: string; product_sku: string }>(
      `SELECT id, product_sku FROM order_items WHERE id = ?`,
      ['item-1']
    )).toEqual({ id: 'item-1', product_sku: '' });
  });
});

describe('OrderRepository', () => {
  let db: InMemorySqliteDatabase;
  let repository: OrderRepository;

  beforeEach(async () => {
    db = await createInMemorySqliteDatabase();
    await runMigrations(db);
    repository = new OrderRepository(db);
  });

  afterEach(() => {
    db?.close();
  });

  it('creates a local order with items, pending status, UUID, and snapshots', async () => {
    const order = await repository.createLocalOrder({
      ownerUserId: 'user-1',
      customerId: 'cust-1',
      customerName: 'Cliente Alpha',
      notes: 'Entregar à tarde',
      items: [
        {
          productId: 'prod-1',
          productSku: 'SKU-001',
          productName: 'Produto A',
          quantity: 2,
          unitPriceSnapshot: 12.5,
        },
        {
          productId: 'prod-2',
          productSku: 'SKU-002',
          productName: 'Produto B',
          quantity: 1,
          unitPriceSnapshot: 5,
        },
      ],
    });

    expect(order.syncStatus).toBe('pending');
    expect(order.serverStatus).toBeNull();
    expect(order.ownerUserId).toBe('user-1');
    expect(order.total).toBe(30);
    expect(order.clientRequestId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    );
    expect(Number.isNaN(Date.parse(order.createdAtDevice))).toBe(false);

    const reloaded = await repository.findById(order.id);
    expect(reloaded).toEqual(order);
  });

  it('rolls back both orders and order_items when insertion fails mid-transaction', async () => {
    const faultyDb = await createInMemorySqliteDatabase({
      beforeRunAsync(sql) {
        if (sql.includes('INSERT INTO order_items')) {
          throw new Error('simulated item insert failure');
        }
      },
    });
    try {
      await runMigrations(faultyDb);
      const faultyRepo = new OrderRepository(faultyDb);

      await expect(
        faultyRepo.createLocalOrder({
          ownerUserId: 'user-1',
          customerId: 'cust-1',
          customerName: 'Cliente Alpha',
          items: [
            {
              productId: 'prod-1',
              productSku: 'SKU-001',
              productName: 'Produto A',
              quantity: 1,
              unitPriceSnapshot: 10,
            },
          ],
        })
      ).rejects.toThrow('simulated item insert failure');

      expect(await faultyDb.getAllAsync(`SELECT id FROM orders`)).toHaveLength(0);
      expect(await faultyDb.getAllAsync(`SELECT id FROM order_items`)).toHaveLength(0);
    } finally {
      faultyDb.close();
    }
  });

  it('updates a failed order, recalculates total, resets to pending, and preserves clientRequestId and createdAtDevice', async () => {
    const created = await repository.createLocalOrder({
      ownerUserId: 'user-1',
      customerId: 'cust-1',
      customerName: 'Cliente Alpha',
      clientRequestId: '11111111-1111-4111-8111-111111111111',
      createdAtDevice: '2026-12-22T09:00:00.000Z',
      items: [
        {
          productId: 'prod-1',
          productSku: 'SKU-001',
          productName: 'Produto A',
          quantity: 1,
          unitPriceSnapshot: 10,
        },
      ],
    });

    await repository.markAsFailed(created.id, 'Preço divergente', 'PRICE_MISMATCH');

    const updated = await repository.updateFailedOrder(created.id, {
      customerId: 'cust-2',
      customerName: 'Cliente Beta',
      notes: 'Corrigido',
      items: [
        {
          productId: 'prod-1',
          productSku: 'SKU-001',
          productName: 'Produto A',
          quantity: 2,
          unitPriceSnapshot: 12.5,
        },
        {
          productId: 'prod-2',
          productSku: 'SKU-002',
          productName: 'Produto B',
          quantity: 1,
          unitPriceSnapshot: 5,
        },
      ],
    });

    expect(updated.syncStatus).toBe('pending');
    expect(updated.lastError).toBeNull();
    expect(updated.lastErrorCode).toBeNull();
    expect(updated.total).toBe(30);
    expect(updated.customerId).toBe('cust-2');
    expect(updated.customerName).toBe('Cliente Beta');
    expect(updated.notes).toBe('Corrigido');
    expect(updated.clientRequestId).toBe(created.clientRequestId);
    expect(updated.createdAtDevice).toBe(created.createdAtDevice);
    expect(updated.items).toHaveLength(2);
  });

  it('rejects updateFailedOrder when status is not failed or lastErrorCode is ORDER_DELETED', async () => {
    const pending = await repository.createLocalOrder({
      ownerUserId: 'user-1',
      customerId: 'cust-1',
      customerName: 'Cliente Alpha',
      items: [
        {
          productId: 'prod-1',
          productSku: 'SKU-001',
          productName: 'Produto A',
          quantity: 1,
          unitPriceSnapshot: 10,
        },
      ],
    });

    await expect(
      repository.updateFailedOrder(pending.id, {
        customerId: 'cust-1',
        customerName: 'Cliente Alpha',
        items: [
          {
            productId: 'prod-1',
            productSku: 'SKU-001',
            productName: 'Produto A',
            quantity: 1,
            unitPriceSnapshot: 10,
          },
        ],
      })
    ).rejects.toThrow();

    await repository.markAsFailed(pending.id, 'Pedido removido no servidor', 'ORDER_DELETED');

    await expect(
      repository.updateFailedOrder(pending.id, {
        customerId: 'cust-1',
        customerName: 'Cliente Alpha',
        items: [
          {
            productId: 'prod-1',
            productSku: 'SKU-001',
            productName: 'Produto A',
            quantity: 1,
            unitPriceSnapshot: 10,
          },
        ],
      })
    ).rejects.toThrow();
  });

  it('filters findAll by ownerUserId, syncStatus, and serverStatus', async () => {
    const o1 = await repository.createLocalOrder({
      ownerUserId: 'user-1',
      customerId: 'cust-1',
      customerName: 'A',
      createdAtDevice: '2026-12-22T10:00:00.000Z',
      items: [{ productId: 'p1', productSku: 'S1', productName: 'P1', quantity: 1, unitPriceSnapshot: 10 }],
    });
    const o2 = await repository.createLocalOrder({
      ownerUserId: 'user-1',
      customerId: 'cust-2',
      customerName: 'B',
      createdAtDevice: '2026-12-22T11:00:00.000Z',
      items: [{ productId: 'p1', productSku: 'S1', productName: 'P1', quantity: 1, unitPriceSnapshot: 20 }],
    });
    await repository.createLocalOrder({
      ownerUserId: 'user-2',
      customerId: 'cust-3',
      customerName: 'C',
      createdAtDevice: '2026-12-22T12:00:00.000Z',
      items: [{ productId: 'p1', productSku: 'S1', productName: 'P1', quantity: 1, unitPriceSnapshot: 30 }],
    });

    await repository.markAsSynced(o2.id, makeServerOrder({ id: 'srv-2', clientRequestId: o2.clientRequestId, status: 'Approved', total: 20 }));

    const user1Orders = await repository.findAll({ ownerUserId: 'user-1' });
    expect(user1Orders.map((o) => o.id)).toEqual([o2.id, o1.id]);

    const pendingUser1 = await repository.findAll({ ownerUserId: 'user-1', syncStatus: 'pending' });
    expect(pendingUser1.map((o) => o.id)).toEqual([o1.id]);

    const approvedUser1 = await repository.findAll({ ownerUserId: 'user-1', serverStatus: 'Approved' });
    expect(approvedUser1.map((o) => o.id)).toEqual([o2.id]);
  });

  it('upsertServerOrders updates synced orders and never overwrites pending or failed orders', async () => {
    const pending = await repository.createLocalOrder({
      ownerUserId: 'user-1',
      customerId: 'cust-1',
      customerName: 'Local Pending',
      clientRequestId: 'req-pending',
      items: [{ productId: 'p1', productSku: 'S1', productName: 'P1', quantity: 1, unitPriceSnapshot: 10 }],
    });
    const failed = await repository.createLocalOrder({
      ownerUserId: 'user-1',
      customerId: 'cust-1',
      customerName: 'Local Failed',
      clientRequestId: 'req-failed',
      items: [{ productId: 'p1', productSku: 'S1', productName: 'P1', quantity: 1, unitPriceSnapshot: 15 }],
    });
    await repository.markAsFailed(failed.id, 'Erro', 'BAD_REQUEST');

    const synced = await repository.createLocalOrder({
      ownerUserId: 'user-1',
      customerId: 'cust-1',
      customerName: 'Local Synced',
      clientRequestId: 'req-synced',
      items: [{ productId: 'p1', productSku: 'S1', productName: 'P1', quantity: 1, unitPriceSnapshot: 20 }],
    });
    await repository.markAsSynced(
      synced.id,
      makeServerOrder({ id: 'srv-synced', clientRequestId: 'req-synced', status: 'Pending', total: 20 })
    );

    await repository.upsertServerOrders('user-1', [
      makeServerOrder({ id: 'srv-pending', clientRequestId: 'req-pending', customerName: 'Server Pending', status: 'Approved', total: 999 }),
      makeServerOrder({ id: 'srv-failed', clientRequestId: 'req-failed', customerName: 'Server Failed', status: 'Approved', total: 888 }),
      makeServerOrder({ id: 'srv-synced', clientRequestId: 'req-synced', customerName: 'Synced Updated', status: 'Invoiced', total: 25 }),
      makeServerOrder({ id: 'srv-new', clientRequestId: 'req-new', customerName: 'New Server Order', status: 'Approved', total: 30 }),
    ]);

    const afterPending = await repository.findById(pending.id);
    expect(afterPending?.syncStatus).toBe('pending');
    expect(afterPending?.customerName).toBe('Local Pending');
    expect(afterPending?.total).toBe(10);

    const afterFailed = await repository.findById(failed.id);
    expect(afterFailed?.syncStatus).toBe('failed');
    expect(afterFailed?.customerName).toBe('Local Failed');
    expect(afterFailed?.total).toBe(15);

    const afterSynced = await repository.findById(synced.id);
    expect(afterSynced?.syncStatus).toBe('synced');
    expect(afterSynced?.serverStatus).toBe('Invoiced');
    expect(afterSynced?.customerName).toBe('Synced Updated');
    expect(afterSynced?.total).toBe(25);

    const afterNew = await repository.findById('srv-new');
    expect(afterNew?.syncStatus).toBe('synced');
    expect(afterNew?.serverStatus).toBe('Approved');
    expect(afterNew?.ownerUserId).toBe('user-1');
    expect(afterNew?.items).toHaveLength(2);
    expect(afterNew?.items[0].productSku).toBe('SKU-001');
  });
});
