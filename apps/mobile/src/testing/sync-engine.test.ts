import { ApiError } from '@/core/api/api-error';
import { runMigrations } from '@/core/database/migrations';
import { OrderRepository } from '@/features/orders/order-repository';
import type { SubmitOrderPayload, SubmitOrderResult } from '@/features/orders/orders-api';
import type { LocalOrder, ServerOrderDto, ServerPagedOrdersResponse } from '@/features/orders/types';
import { ProductRepository } from '@/features/products/product-repository';
import { CatalogSyncService } from '@/features/sync/catalog-sync-service';
import { OrderStatusSyncService } from '@/features/sync/order-status-sync-service';
import { OrderSyncService } from '@/features/sync/order-sync-service';
import { SyncEngine } from '@/features/sync/sync-engine';
import type { CatalogSnapshotResponse } from '@/features/sync/types';

import {
  createInMemorySqliteDatabase,
  type InMemorySqliteDatabase,
} from './in-memory-sqlite';

const OWNER_ID = 'seller-1';

function buildServerOrderFromPayload(
  payload: SubmitOrderPayload,
  overrides: Partial<ServerOrderDto> = {}
): ServerOrderDto {
  return {
    id: overrides.id ?? `srv-${payload.clientRequestId}`,
    number: overrides.number ?? 1001,
    clientRequestId: payload.clientRequestId,
    customerId: payload.customerId,
    customerName: overrides.customerName ?? 'Cliente Alpha',
    sellerId: OWNER_ID,
    sellerName: 'Vendedor 1',
    status: overrides.status ?? 'Pending',
    notes: payload.notes ?? null,
    total: overrides.total ?? 30,
    createdAtDevice: payload.createdAtDevice,
    syncedAt: overrides.syncedAt ?? '2026-12-22T15:00:00.000Z',
    version: overrides.version ?? 1,
    items:
      overrides.items ??
      payload.items.map((item, idx) => ({
        id: `srv-item-${idx + 1}`,
        productId: item.productId,
        productSku: `SKU-${idx + 1}`,
        productName: `Produto ${idx + 1}`,
        quantity: item.quantity,
        unitPrice: 15,
        total: 15 * item.quantity,
      })),
  };
}

function buildSnapshot(stockQty = 100, serverTime = '2026-12-22T16:00:00.000Z'): CatalogSnapshotResponse {
  return {
    customers: [
      {
        id: 'cust-1',
        name: 'Cliente Alpha',
        document: '11222333000181',
        email: 'alpha@test.com',
        phone: '11999990000',
        city: 'São Paulo',
        state: 'SP',
        createdAt: serverTime,
        updatedAt: serverTime,
      },
    ],
    products: [
      {
        id: 'prod-1',
        sku: 'SKU-001',
        name: 'Produto A',
        price: 12.5,
        stockQty,
        isActive: true,
        version: 2,
        createdAt: serverTime,
        updatedAt: serverTime,
      },
    ],
    serverTime,
  };
}

async function seedPendingOrder(
  repo: OrderRepository,
  createdAtDevice: string,
  overrides: {
    clientRequestId?: string;
    notes?: string | null;
    quantity?: number;
  } = {}
): Promise<LocalOrder> {
  return repo.createLocalOrder({
    ownerUserId: OWNER_ID,
    customerId: 'cust-1',
    customerName: 'Cliente Alpha',
    notes: overrides.notes ?? null,
    clientRequestId: overrides.clientRequestId,
    createdAtDevice,
    items: [
      {
        productId: 'prod-1',
        productSku: 'SKU-001',
        productName: 'Produto A',
        quantity: overrides.quantity ?? 2,
        unitPriceSnapshot: 12.5,
      },
    ],
  });
}

describe('OrderSyncService & SyncEngine', () => {
  let db: InMemorySqliteDatabase;
  let orderRepo: OrderRepository;
  let productRepo: ProductRepository;

  beforeEach(async () => {
    db = await createInMemorySqliteDatabase();
    await runMigrations(db);
    orderRepo = new OrderRepository(db);
    productRepo = new ProductRepository(db);
  });

  afterEach(() => {
    db?.close();
  });

  it('sends pending orders in FIFO order (created_at_device ASC) handling both 201 and 200', async () => {
    const order1 = await seedPendingOrder(orderRepo, '2026-12-22T10:00:00.000Z', {
      clientRequestId: 'uuid-first',
    });
    const order2 = await seedPendingOrder(orderRepo, '2026-12-22T11:00:00.000Z', {
      clientRequestId: 'uuid-second',
    });

    const sentIds: string[] = [];
    const submit = jest.fn(async (payload: SubmitOrderPayload): Promise<SubmitOrderResult> => {
      sentIds.push(payload.clientRequestId);
      if (payload.clientRequestId === 'uuid-first') {
        return {
          status: 201,
          order: buildServerOrderFromPayload(payload, {
            id: 'srv-1',
            number: 1001,
            status: 'Pending',
          }),
        };
      }
      return {
        status: 200,
        order: buildServerOrderFromPayload(payload, {
          id: 'srv-2',
          number: 1002,
          status: 'Approved',
        }),
      };
    });

    const service = new OrderSyncService({ db, submit });
    const result = await service.processPendingQueue(OWNER_ID);

    expect(sentIds).toEqual(['uuid-first', 'uuid-second']);
    expect(result).toEqual({
      syncedCount: 2,
      failedCount: 0,
      stoppedBy: null,
      lastErrorMessage: null,
    });

    const updated1 = await orderRepo.findById(order1.id);
    const updated2 = await orderRepo.findById(order2.id);
    expect(updated1?.syncStatus).toBe('synced');
    expect(updated1?.serverNumber).toBe(1001);
    expect(updated1?.serverStatus).toBe('Pending');
    expect(updated2?.syncStatus).toBe('synced');
    expect(updated2?.serverNumber).toBe(1002);
    expect(updated2?.serverStatus).toBe('Approved');
  });

  it('recovers original server number after lost response using the same clientRequestId', async () => {
    const order = await seedPendingOrder(orderRepo, '2026-12-22T10:00:00.000Z', {
      clientRequestId: 'uuid-lost-response',
    });

    const serverState = new Map<string, ServerOrderDto>();
    let attempt = 0;

    const submit = jest.fn(async (payload: SubmitOrderPayload): Promise<SubmitOrderResult> => {
      attempt += 1;
      if (attempt === 1) {
        // Simulate server persisted the order, then connection dropped before response arrived
        serverState.set(
          payload.clientRequestId,
          buildServerOrderFromPayload(payload, { id: 'srv-lost', number: 1042, status: 'Pending' })
        );
        throw new ApiError('Sem conexão com o servidor.', { isNetworkError: true });
      }

      const existing = serverState.get(payload.clientRequestId);
      if (existing) {
        return { status: 200, order: existing };
      }

      throw new Error('Unexpected duplicate creation');
    });

    const service = new OrderSyncService({ db, submit });

    const first = await service.processPendingQueue(OWNER_ID);
    expect(first.stoppedBy).toBe('network');
    expect(first.syncedCount).toBe(0);

    const afterFirst = await orderRepo.findById(order.id);
    expect(afterFirst?.syncStatus).toBe('pending');
    expect(afterFirst?.clientRequestId).toBe('uuid-lost-response');

    const second = await service.processPendingQueue(OWNER_ID);
    expect(second.stoppedBy).toBeNull();
    expect(second.syncedCount).toBe(1);

    const afterSecond = await orderRepo.findById(order.id);
    expect(afterSecond?.syncStatus).toBe('synced');
    expect(afterSecond?.serverNumber).toBe(1042);
    expect(afterSecond?.clientRequestId).toBe('uuid-lost-response');
    expect(submit).toHaveBeenCalledTimes(2);
    expect(submit.mock.calls[0][0].clientRequestId).toBe('uuid-lost-response');
    expect(submit.mock.calls[1][0].clientRequestId).toBe('uuid-lost-response');
  });

  it('stops queue immediately on network error or 500 without sending the second order', async () => {
    const order1 = await seedPendingOrder(orderRepo, '2026-12-22T10:00:00.000Z', {
      clientRequestId: 'uuid-1',
    });
    const order2 = await seedPendingOrder(orderRepo, '2026-12-22T11:00:00.000Z', {
      clientRequestId: 'uuid-2',
    });

    const netSubmit = jest.fn(async () => {
      throw new ApiError('Timeout de rede.', { isNetworkError: true });
    });

    const netService = new OrderSyncService({ db, submit: netSubmit });
    const netResult = await netService.processPendingQueue(OWNER_ID);
    expect(netResult.stoppedBy).toBe('network');
    expect(netSubmit).toHaveBeenCalledTimes(1);
    expect((await orderRepo.findById(order1.id))?.syncStatus).toBe('pending');
    expect((await orderRepo.findById(order2.id))?.syncStatus).toBe('pending');

    const serverSubmit = jest.fn(async () => {
      throw new ApiError('Erro interno do servidor.', { status: 500 });
    });

    const serverService = new OrderSyncService({ db, submit: serverSubmit });
    const serverResult = await serverService.processPendingQueue(OWNER_ID);
    expect(serverResult.stoppedBy).toBe('server');
    expect(serverSubmit).toHaveBeenCalledTimes(1);
    expect((await orderRepo.findById(order1.id))?.syncStatus).toBe('pending');
    expect((await orderRepo.findById(order2.id))?.syncStatus).toBe('pending');
  });

  it('coalesces simultaneous syncAll() calls with single-flight SyncLock', async () => {
    await seedPendingOrder(orderRepo, '2026-12-22T10:00:00.000Z', {
      clientRequestId: 'uuid-lock-1',
    });

    let resolveSubmit!: (value: SubmitOrderResult) => void;
    let markSubmitStarted!: () => void;
    const submitStarted = new Promise<void>((resolve) => {
      markSubmitStarted = resolve;
    });

    const submit = jest.fn(
      (payload: SubmitOrderPayload) =>
        new Promise<SubmitOrderResult>((resolve) => {
          resolveSubmit = resolve;
          markSubmitStarted();
          void payload;
        })
    );

    const fetchSnapshot = jest.fn(async () => buildSnapshot(80));
    const fetchOrders = jest.fn(async (): Promise<ServerPagedOrdersResponse> => ({
      items: [],
      page: 1,
      pageSize: 100,
      totalCount: 0,
    }));

    const engine = new SyncEngine({
      db,
      catalogSyncService: new CatalogSyncService({ db, fetchSnapshot }),
      orderSyncService: new OrderSyncService({ db, submit }),
      orderStatusSyncService: new OrderStatusSyncService({ db, fetchOrders }),
    });

    const syncOptions = {
      ownerUserId: OWNER_ID,
      isOnline: true,
      canCreateOrders: true,
      canReadOrders: true,
    };

    const p1 = engine.syncAll(syncOptions);
    const p2 = engine.syncAll(syncOptions);
    expect(p1).toBe(p2);
    expect(engine.isSyncing).toBe(true);

    await submitStarted;

    resolveSubmit({
      status: 201,
      order: buildServerOrderFromPayload(
        {
          clientRequestId: 'uuid-lock-1',
          customerId: 'cust-1',
          createdAtDevice: '2026-12-22T10:00:00.000Z',
          items: [{ productId: 'prod-1', quantity: 2 }],
        },
        { id: 'srv-lock-1', number: 1010 }
      ),
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual(r2);
    expect(engine.isSyncing).toBe(false);
    expect(submit).toHaveBeenCalledTimes(1);
    expect(fetchSnapshot).toHaveBeenCalledTimes(1);
    expect(fetchOrders).toHaveBeenCalledTimes(1);
  });

  it('stops queue on 401 and keeps orders pending without hitting snapshot or GET /orders', async () => {
    const order = await seedPendingOrder(orderRepo, '2026-12-22T10:00:00.000Z', {
      clientRequestId: 'uuid-401',
    });

    const submit = jest.fn(async () => {
      throw new ApiError('Sessão expirada.', { status: 401 });
    });
    const fetchSnapshot = jest.fn(async () => buildSnapshot(50));
    const fetchOrders = jest.fn(async (): Promise<ServerPagedOrdersResponse> => ({
      items: [],
      page: 1,
      pageSize: 100,
      totalCount: 0,
    }));

    const engine = new SyncEngine({
      db,
      catalogSyncService: new CatalogSyncService({ db, fetchSnapshot }),
      orderSyncService: new OrderSyncService({ db, submit }),
      orderStatusSyncService: new OrderStatusSyncService({ db, fetchOrders }),
    });

    const result = await engine.syncAll({
      ownerUserId: OWNER_ID,
      isOnline: true,
      canCreateOrders: true,
      canReadOrders: true,
    });

    expect(result.queue?.stoppedBy).toBe('auth');
    expect(fetchSnapshot).not.toHaveBeenCalled();
    expect(fetchOrders).not.toHaveBeenCalled();
    expect((await orderRepo.findById(order.id))?.syncStatus).toBe('pending');
  });

  it('calls refreshPermissions/onForbidden on 403, preserves pending UUID, and succeeds after permission restored', async () => {
    const order = await seedPendingOrder(orderRepo, '2026-12-22T10:00:00.000Z', {
      clientRequestId: 'uuid-403-keep',
    });

    const onForbidden = jest.fn(async () => {});
    const refreshPermissions = jest.fn(async () => {});
    let allowCreate = false;

    const submit = jest.fn(async (payload: SubmitOrderPayload): Promise<SubmitOrderResult> => {
      if (!allowCreate) {
        throw new ApiError('Sem permissão para criar pedidos.', { status: 403 });
      }
      return {
        status: 201,
        order: buildServerOrderFromPayload(payload, { id: 'srv-403-ok', number: 1099 }),
      };
    });

    const engine = new SyncEngine({
      db,
      catalogSyncService: new CatalogSyncService({ db, fetchSnapshot: async () => buildSnapshot(90) }),
      orderSyncService: new OrderSyncService({ db, submit, onForbidden }),
      orderStatusSyncService: new OrderStatusSyncService({
        db,
        fetchOrders: async () => ({ items: [], page: 1, pageSize: 100, totalCount: 0 }),
      }),
      refreshPermissions,
    });

    const blockedResult = await engine.syncAll({
      ownerUserId: OWNER_ID,
      isOnline: true,
      canCreateOrders: true,
      canReadOrders: true,
    });

    expect(blockedResult.queue?.stoppedBy).toBe('permission');
    expect(blockedResult.blockedByCreatePermission).toBe(true);
    expect(onForbidden).toHaveBeenCalledTimes(1);
    expect(refreshPermissions).toHaveBeenCalledTimes(1);

    const stillPending = await orderRepo.findById(order.id);
    expect(stillPending?.syncStatus).toBe('pending');
    expect(stillPending?.clientRequestId).toBe('uuid-403-keep');

    // Re-enable permission and retry
    allowCreate = true;
    const retryResult = await engine.syncAll({
      ownerUserId: OWNER_ID,
      isOnline: true,
      canCreateOrders: true,
      canReadOrders: true,
    });

    expect(retryResult.queue?.syncedCount).toBe(1);
    expect(retryResult.blockedByCreatePermission).toBe(false);

    const synced = await orderRepo.findById(order.id);
    expect(synced?.syncStatus).toBe('synced');
    expect(synced?.serverNumber).toBe(1099);
    expect(synced?.clientRequestId).toBe('uuid-403-keep');
    expect(submit.mock.calls[1][0].clientRequestId).toBe('uuid-403-keep');
  });

  it('marks 409 ORDER_DELETED as failed with code ORDER_DELETED and advances to the second order', async () => {
    const order1 = await seedPendingOrder(orderRepo, '2026-12-22T10:00:00.000Z', {
      clientRequestId: 'uuid-deleted',
    });
    const order2 = await seedPendingOrder(orderRepo, '2026-12-22T11:00:00.000Z', {
      clientRequestId: 'uuid-valid-after-deleted',
    });

    const submit = jest.fn(async (payload: SubmitOrderPayload): Promise<SubmitOrderResult> => {
      if (payload.clientRequestId === 'uuid-deleted') {
        throw new ApiError('Pedido excluído.', { status: 409, code: 'ORDER_DELETED' });
      }
      return {
        status: 201,
        order: buildServerOrderFromPayload(payload, { id: 'srv-after', number: 1020 }),
      };
    });

    const service = new OrderSyncService({ db, submit });
    const result = await service.processPendingQueue(OWNER_ID);

    expect(result.failedCount).toBe(1);
    expect(result.syncedCount).toBe(1);
    expect(result.stoppedBy).toBeNull();

    const failed = await orderRepo.findById(order1.id);
    expect(failed?.syncStatus).toBe('failed');
    expect(failed?.lastErrorCode).toBe('ORDER_DELETED');
    expect(failed?.lastError).toBe(
      'Este pedido foi excluído e não pode ser reenviado com a mesma chave.'
    );

    const synced = await orderRepo.findById(order2.id);
    expect(synced?.syncStatus).toBe('synced');
    expect(synced?.serverNumber).toBe(1020);
  });

  it('marks 400/422 as failed and advances; after updateFailedOrder resends with the same UUID and succeeds', async () => {
    const order1 = await seedPendingOrder(orderRepo, '2026-12-22T10:00:00.000Z', {
      clientRequestId: 'uuid-invalid-then-fixed',
      quantity: 99,
    });
    const order2 = await seedPendingOrder(orderRepo, '2026-12-22T11:00:00.000Z', {
      clientRequestId: 'uuid-good-2',
      quantity: 1,
    });

    const submit = jest.fn(async (payload: SubmitOrderPayload): Promise<SubmitOrderResult> => {
      if (payload.items[0].quantity > 10) {
        throw new ApiError('Estoque insuficiente para o Produto A.', {
          status: 422,
          code: 'INSUFFICIENT_STOCK',
        });
      }
      return {
        status: 201,
        order: buildServerOrderFromPayload(payload, {
          id: `srv-${payload.clientRequestId}`,
          number: payload.clientRequestId === 'uuid-good-2' ? 1030 : 1031,
        }),
      };
    });

    const service = new OrderSyncService({ db, submit });
    const firstRun = await service.processPendingQueue(OWNER_ID);

    expect(firstRun.failedCount).toBe(1);
    expect(firstRun.syncedCount).toBe(1);
    expect(firstRun.stoppedBy).toBeNull();

    const failedOrder = await orderRepo.findById(order1.id);
    expect(failedOrder?.syncStatus).toBe('failed');
    expect(failedOrder?.lastError).toBe('Estoque insuficiente para o Produto A.');
    expect((await orderRepo.findById(order2.id))?.syncStatus).toBe('synced');

    // Edit failed order keeping same clientRequestId
    await orderRepo.updateFailedOrder(order1.id, {
      customerId: 'cust-1',
      customerName: 'Cliente Alpha',
      notes: 'Quantidade corrigida',
      items: [
        {
          productId: 'prod-1',
          productSku: 'SKU-001',
          productName: 'Produto A',
          quantity: 2,
          unitPriceSnapshot: 12.5,
        },
      ],
    });

    const secondRun = await service.processPendingQueue(OWNER_ID);
    expect(secondRun.syncedCount).toBe(1);
    expect(secondRun.failedCount).toBe(0);

    const fixedOrder = await orderRepo.findById(order1.id);
    expect(fixedOrder?.syncStatus).toBe('synced');
    expect(fixedOrder?.serverNumber).toBe(1031);
    expect(fixedOrder?.clientRequestId).toBe('uuid-invalid-then-fixed');
  });

  it('updates stock_qty solely from snapshot and updates server_status from GET /orders without overwriting pending/failed orders', async () => {
    const syncedOrder = await seedPendingOrder(orderRepo, '2026-12-22T09:00:00.000Z', {
      clientRequestId: 'uuid-synced-status',
    });
    await orderRepo.markAsSynced(
      syncedOrder.id,
      buildServerOrderFromPayload(
        {
          clientRequestId: 'uuid-synced-status',
          customerId: 'cust-1',
          createdAtDevice: '2026-12-22T09:00:00.000Z',
          items: [{ productId: 'prod-1', quantity: 2 }],
        },
        { id: 'srv-status-1', number: 1050, status: 'Pending' }
      )
    );

    const pendingOrder = await seedPendingOrder(orderRepo, '2026-12-22T10:00:00.000Z', {
      clientRequestId: 'uuid-stay-pending',
    });
    const failedOrder = await seedPendingOrder(orderRepo, '2026-12-22T10:30:00.000Z', {
      clientRequestId: 'uuid-stay-failed',
    });
    await orderRepo.markAsFailed(failedOrder.id, 'Erro de validação', 'VALIDATION_ERROR');

    // Initial catalog has stockQty = 50
    const initialCatalog = new CatalogSyncService({
      db,
      fetchSnapshot: async () => buildSnapshot(50, '2026-12-22T09:00:00.000Z'),
    });
    await initialCatalog.syncCatalog();
    expect((await productRepo.findAll())[0].stockQty).toBe(50);

    // Post-batch snapshot returns stockQty = 42 (not locally decremented)
    const engine = new SyncEngine({
      db,
      catalogSyncService: new CatalogSyncService({
        db,
        fetchSnapshot: async () => buildSnapshot(42, '2026-12-22T16:00:00.000Z'),
      }),
      orderSyncService: new OrderSyncService({ db, submit: jest.fn() }),
      orderStatusSyncService: new OrderStatusSyncService({
        db,
        fetchOrders: async (page) => {
          if (page === 1) {
            return {
              page: 1,
              pageSize: 100,
              totalCount: 3,
              items: [
                buildServerOrderFromPayload(
                  {
                    clientRequestId: 'uuid-synced-status',
                    customerId: 'cust-1',
                    createdAtDevice: '2026-12-22T09:00:00.000Z',
                    items: [{ productId: 'prod-1', quantity: 2 }],
                  },
                  { id: 'srv-status-1', number: 1050, status: 'Approved' }
                ),
                buildServerOrderFromPayload(
                  {
                    clientRequestId: 'uuid-stay-pending',
                    customerId: 'cust-1',
                    createdAtDevice: '2026-12-22T10:00:00.000Z',
                    items: [{ productId: 'prod-1', quantity: 2 }],
                  },
                  { id: 'srv-p', number: 1051, status: 'Invoiced' }
                ),
                buildServerOrderFromPayload(
                  {
                    clientRequestId: 'uuid-stay-failed',
                    customerId: 'cust-1',
                    createdAtDevice: '2026-12-22T10:30:00.000Z',
                    items: [{ productId: 'prod-1', quantity: 2 }],
                  },
                  { id: 'srv-f', number: 1052, status: 'Canceled' }
                ),
              ],
            };
          }
          return { page, pageSize: 100, totalCount: 3, items: [] };
        },
      }),
    });

    const result = await engine.syncAll({
      ownerUserId: OWNER_ID,
      isOnline: true,
      canCreateOrders: false, // keep pendingOrder unsent
      canReadOrders: true,
    });

    expect(result.blockedByCreatePermission).toBe(true);
    expect(result.serverOrdersCount).toBe(3);

    // Stock updated strictly from snapshot
    expect((await productRepo.findAll())[0].stockQty).toBe(42);

    // Synced order got Approved status
    expect((await orderRepo.findById(syncedOrder.id))?.serverStatus).toBe('Approved');

    // Pending and failed orders were NOT overwritten
    expect((await orderRepo.findById(pendingOrder.id))?.syncStatus).toBe('pending');
    expect((await orderRepo.findById(pendingOrder.id))?.serverStatus).toBeNull();
    expect((await orderRepo.findById(failedOrder.id))?.syncStatus).toBe('failed');
    expect((await orderRepo.findById(failedOrder.id))?.serverStatus).toBeNull();
  });
});
