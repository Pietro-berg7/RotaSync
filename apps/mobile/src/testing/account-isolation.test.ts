import {
  AxiosError,
  type AxiosAdapter,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';

import { configureHttpAuth, createHttpClient } from '@/core/api/http-client';
import {
  getLocalDataOwner,
  setLocalDataOwner,
} from '@/core/database/local-owner';
import { runMigrations } from '@/core/database/migrations';
import type { ISecureTokenStorage } from '@/core/storage/secure-storage';
import * as authApi from '@/features/auth/auth-api';
import {
  bumpSessionEpoch,
  resetSessionEpochForTests,
} from '@/features/auth/session-epoch';
import { SessionService } from '@/features/auth/session-service';
import type { AuthResponse, UserIdentity } from '@/features/auth/types';
import { OrderRepository } from '@/features/orders/order-repository';
import { CatalogSyncService } from '@/features/sync/catalog-sync-service';
import { OrderStatusSyncService } from '@/features/sync/order-status-sync-service';
import { OrderSyncService } from '@/features/sync/order-sync-service';
import { SyncEngine } from '@/features/sync/sync-engine';

import {
  createInMemorySqliteDatabase,
  type InMemorySqliteDatabase,
} from './in-memory-sqlite';

function createInMemorySecureStorage(): ISecureTokenStorage {
  let accessToken: string | null = null;
  let refreshToken: string | null = null;
  let user: UserIdentity | null = null;

  return {
    async getAccessToken() {
      return accessToken;
    },
    async getRefreshToken() {
      return refreshToken;
    },
    async getUser() {
      return user;
    },
    async saveSession(nextAccess, nextRefresh, nextUser) {
      accessToken = nextAccess;
      refreshToken = nextRefresh;
      user = nextUser;
    },
    async saveUser(nextUser) {
      user = nextUser;
    },
    async updateTokens(nextAccess, nextRefresh) {
      accessToken = nextAccess;
      refreshToken = nextRefresh;
    },
    async clear() {
      accessToken = null;
      refreshToken = null;
      user = null;
    },
  };
}

function makeResponse<T>(
  config: InternalAxiosRequestConfig,
  status: number,
  data: T
): AxiosResponse<T> {
  return {
    data,
    status,
    statusText: String(status),
    headers: {},
    config,
  };
}

function makeHttpError(
  config: InternalAxiosRequestConfig,
  status: number,
  data: unknown = { title: 'Unauthorized' }
): AxiosError {
  return new AxiosError(
    `Request failed with status code ${status}`,
    AxiosError.ERR_BAD_REQUEST,
    config,
    undefined,
    makeResponse(config, status, data)
  );
}

const sellerA: UserIdentity = {
  id: 'seller-a',
  name: 'Vendedor A',
  email: 'a@rotasync.test',
  role: 'Seller',
};

const sellerB: UserIdentity = {
  id: 'seller-b',
  name: 'Vendedor B',
  email: 'b@rotasync.test',
  role: 'Seller',
};

function makeAuthResponse(user: UserIdentity, tokenSuffix: string): AuthResponse {
  return {
    accessToken: `access-${tokenSuffix}`,
    refreshToken: `refresh-${tokenSuffix}`,
    expiresIn: 900,
    user,
  };
}

const NOW = '2026-12-22T18:00:00.000Z';

async function seedCatalog(db: InMemorySqliteDatabase): Promise<void> {
  await db.runAsync(
    `INSERT INTO customers (id, name, document, email, phone, city, state, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ['cust-a', 'Cliente Conta A', '11111111000111', 'a@cli.com', '11999990000', 'SP', 'SP', NOW, NOW]
  );
  await db.runAsync(
    `INSERT INTO products (id, sku, name, price, stock_qty, is_active, version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ['prod-a', 'SKU-A', 'Produto Conta A', 10, 50, 1, 1, NOW, NOW]
  );
}

describe('Account isolation and local owner guard (real SQLite)', () => {
  let db: InMemorySqliteDatabase;
  let storage: ISecureTokenStorage;
  let orderRepo: OrderRepository;

  beforeEach(async () => {
    resetSessionEpochForTests();
    db = await createInMemorySqliteDatabase();
    await runMigrations(db);
    storage = createInMemorySecureStorage();
    orderRepo = new OrderRepository(db);
  });

  afterEach(() => {
    db?.close();
    jest.restoreAllMocks();
  });

  it('session expiration (401) clears SecureStore but preserves local_data_owner_id and orders', async () => {
    await setLocalDataOwner(db, sellerA.id, sellerA.email);
    await seedCatalog(db);
    await orderRepo.createLocalOrder({
      ownerUserId: sellerA.id,
      customerId: 'cust-a',
      customerName: 'Cliente Conta A',
      items: [
        {
          productId: 'prod-a',
          productSku: 'SKU-A',
          productName: 'Produto Conta A',
          quantity: 1,
          unitPriceSnapshot: 10,
        },
      ],
    });
    await storage.saveSession('expired', 'refresh-a', sellerA);

    const onSessionExpired = jest.fn();
    const adapter: AxiosAdapter = async (config) => {
      throw makeHttpError(config, 401);
    };

    configureHttpAuth({ storage, onSessionExpired });
    const client = createHttpClient({ baseURL: 'http://test.local/api', adapter });

    await expect(client.get('/orders')).rejects.toBeDefined();

    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    await expect(storage.getRefreshToken()).resolves.toBeNull();
    await expect(storage.getUser()).resolves.toBeNull();

    const owner = await getLocalDataOwner(db);
    expect(owner).toEqual({ ownerId: sellerA.id, ownerEmail: sellerA.email });
    const orders = await orderRepo.findAll({ ownerUserId: sellerA.id });
    expect(orders).toHaveLength(1);
  });

  it('same seller re-authenticating after expiration recovers pending/failed orders intact', async () => {
    await setLocalDataOwner(db, sellerA.id, sellerA.email);
    await seedCatalog(db);
    const pending = await orderRepo.createLocalOrder({
      ownerUserId: sellerA.id,
      customerId: 'cust-a',
      customerName: 'Cliente Conta A',
      items: [
        {
          productId: 'prod-a',
          productSku: 'SKU-A',
          productName: 'Produto Conta A',
          quantity: 2,
          unitPriceSnapshot: 10,
        },
      ],
    });
    const failed = await orderRepo.createLocalOrder({
      ownerUserId: sellerA.id,
      customerId: 'cust-a',
      customerName: 'Cliente Conta A',
      items: [
        {
          productId: 'prod-a',
          productSku: 'SKU-A',
          productName: 'Produto Conta A',
          quantity: 1,
          unitPriceSnapshot: 10,
        },
      ],
    });
    await orderRepo.markAsFailed(failed.id, 'Estoque insuficiente', 'VALIDATION_ERROR');

    // SecureStore is empty (expired session).
    const mockApi: typeof authApi = {
      loginRequest: jest.fn().mockResolvedValue(makeAuthResponse(sellerA, 'a2')),
      refreshRequest: jest.fn(),
      logoutRequest: jest.fn(),
      getMeRequest: jest.fn(),
    };

    const service = new SessionService({ storage, db, api: mockApi });
    const result = await service.login(sellerA.email, 'pass');

    expect(result).toEqual({ status: 'authenticated', user: sellerA });
    const orders = await orderRepo.findAll({ ownerUserId: sellerA.id });
    expect(orders.map((o) => o.id).sort()).toEqual([failed.id, pending.id].sort());
  });

  it('different seller logging in with pending orders (even when SecureStore is empty) returns account_conflict and preserves previous data', async () => {
    await setLocalDataOwner(db, sellerA.id, sellerA.email);
    await seedCatalog(db);
    await orderRepo.createLocalOrder({
      ownerUserId: sellerA.id,
      customerId: 'cust-a',
      customerName: 'Cliente Conta A',
      items: [
        {
          productId: 'prod-a',
          productSku: 'SKU-A',
          productName: 'Produto Conta A',
          quantity: 1,
          unitPriceSnapshot: 10,
        },
      ],
    });

    // SecureStore is empty!
    const mockApi: typeof authApi = {
      loginRequest: jest.fn().mockResolvedValue(makeAuthResponse(sellerB, 'b1')),
      refreshRequest: jest.fn(),
      logoutRequest: jest.fn().mockResolvedValue(undefined),
      getMeRequest: jest.fn(),
    };

    const service = new SessionService({ storage, db, api: mockApi });
    const result = await service.login(sellerB.email, 'pass');

    expect(result).toEqual({
      status: 'account_conflict',
      previousOwnerEmail: sellerA.email,
      pendingCount: 1,
    });
    expect(mockApi.logoutRequest).toHaveBeenCalledWith('refresh-b1');
    await expect(storage.getRefreshToken()).resolves.toBeNull();
    await expect(storage.getUser()).resolves.toBeNull();

    // Previous owner's orders and catalog remain intact.
    expect(await getLocalDataOwner(db)).toEqual({
      ownerId: sellerA.id,
      ownerEmail: sellerA.email,
    });
    expect(await orderRepo.findAll({ ownerUserId: sellerA.id })).toHaveLength(1);
    const customers = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) AS count FROM customers'
    );
    expect(customers?.count).toBe(1);
  });

  it('different seller confirming forceDiscardOtherAccount clears DB, sets new owner, and isolates data', async () => {
    await setLocalDataOwner(db, sellerA.id, sellerA.email);
    await seedCatalog(db);
    await orderRepo.createLocalOrder({
      ownerUserId: sellerA.id,
      customerId: 'cust-a',
      customerName: 'Cliente Conta A',
      items: [
        {
          productId: 'prod-a',
          productSku: 'SKU-A',
          productName: 'Produto Conta A',
          quantity: 1,
          unitPriceSnapshot: 10,
        },
      ],
    });

    const mockApi: typeof authApi = {
      loginRequest: jest.fn().mockResolvedValue(makeAuthResponse(sellerB, 'b2')),
      refreshRequest: jest.fn(),
      logoutRequest: jest.fn(),
      getMeRequest: jest.fn(),
    };

    const service = new SessionService({ storage, db, api: mockApi });
    const result = await service.login(sellerB.email, 'pass', {
      forceDiscardOtherAccount: true,
    });

    expect(result).toEqual({ status: 'authenticated', user: sellerB });
    expect(await getLocalDataOwner(db)).toEqual({
      ownerId: sellerB.id,
      ownerEmail: sellerB.email,
    });
    expect(await orderRepo.findAll({ ownerUserId: sellerA.id })).toHaveLength(0);
    expect(await orderRepo.findAll({ ownerUserId: sellerB.id })).toHaveLength(0);
    const customers = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) AS count FROM customers'
    );
    expect(customers?.count).toBe(0);
    await expect(storage.getUser()).resolves.toEqual(sellerB);
  });

  it('legacy DB with existing rows and NO local_data_owner_id (and empty SecureStore) returns account_conflict until discarded', async () => {
    // Seed rows with NO local_data_owner_id in sync_meta and NO owner_user_id on order.
    await seedCatalog(db);
    await db.runAsync(
      `INSERT INTO orders (id, client_request_id, customer_id, customer_name, total, sync_status, created_at_device, owner_user_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ['legacy-1', 'req-legacy', 'cust-a', 'Cliente Conta A', 10, 'pending', NOW, null]
    );

    const mockApi: typeof authApi = {
      loginRequest: jest.fn().mockResolvedValue(makeAuthResponse(sellerB, 'b3')),
      refreshRequest: jest.fn(),
      logoutRequest: jest.fn().mockResolvedValue(undefined),
      getMeRequest: jest.fn(),
    };

    const service = new SessionService({ storage, db, api: mockApi });
    const conflictResult = await service.login(sellerB.email, 'pass');

    expect(conflictResult).toEqual({
      status: 'account_conflict',
      previousOwnerEmail: null,
      pendingCount: 1,
    });

    const stillLegacy = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) AS count FROM orders'
    );
    expect(stillLegacy?.count).toBe(1);

    const discardResult = await service.login(sellerB.email, 'pass', {
      forceDiscardOtherAccount: true,
    });
    expect(discardResult).toEqual({ status: 'authenticated', user: sellerB });
    expect(await getLocalDataOwner(db)).toEqual({
      ownerId: sellerB.id,
      ownerEmail: sellerB.email,
    });
    const afterDiscard = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) AS count FROM orders'
    );
    expect(afterDiscard?.count).toBe(0);
  });

  it('stale CatalogSyncService and SyncEngine response resolving after bumpSessionEpoch does NOT write to SQLite', async () => {
    let resolveSnapshot!: () => void;
    const snapshotGate = new Promise<void>((resolve) => {
      resolveSnapshot = resolve;
    });
    let markStarted!: () => void;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });

    const catalogSyncService = new CatalogSyncService({
      db,
      fetchSnapshot: async () => {
        markStarted();
        await snapshotGate;
        return {
          customers: [
            {
              id: 'stale-cust',
              name: 'Cliente Stale',
              document: '99999999000199',
              email: null,
              phone: null,
              city: null,
              state: null,
              createdAt: NOW,
              updatedAt: NOW,
            },
          ],
          products: [
            {
              id: 'stale-prod',
              sku: 'SKU-STALE',
              name: 'Produto Stale',
              price: 99,
              stockQty: 1,
              isActive: true,
              version: 1,
              createdAt: NOW,
              updatedAt: NOW,
            },
          ],
          serverTime: NOW,
        };
      },
    });

    const orderSyncService = new OrderSyncService({ db });
    const orderStatusSyncService = new OrderStatusSyncService({
      db,
      fetchOrders: jest.fn(async () => ({
        items: [],
        totalCount: 0,
        page: 1,
        pageSize: 100,
      })),
    });

    const syncEngine = new SyncEngine({
      db,
      catalogSyncService,
      orderSyncService,
      orderStatusSyncService,
    });

    const syncPromise = syncEngine.syncAll({
      ownerUserId: sellerA.id,
      isOnline: true,
      canCreateOrders: false,
      canReadOrders: true,
    });

    await started;
    bumpSessionEpoch();
    resolveSnapshot();
    await syncPromise;

    const customers = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) AS count FROM customers'
    );
    const products = await db.getFirstAsync<{ count: number }>(
      'SELECT COUNT(*) AS count FROM products'
    );
    expect(customers?.count).toBe(0);
    expect(products?.count).toBe(0);
  });
});
