import { AxiosError, type AxiosAdapter, type AxiosResponse, type InternalAxiosRequestConfig } from 'axios';

import { configureHttpAuth, createHttpClient } from '@/core/api/http-client';
import { runMigrations } from '@/core/database/migrations';
import type { ISecureTokenStorage } from '@/core/storage/secure-storage';
import * as authApi from '@/features/auth/auth-api';
import {
  DEFAULT_SELLER_PERMISSIONS,
  hasPermission,
  type UserPermissions,
} from '@/features/auth/permissions';
import { SessionService } from '@/features/auth/session-service';
import type { UserIdentity } from '@/features/auth/types';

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

function makeSeller(id: string, permissions: UserPermissions): UserIdentity {
  return {
    id,
    name: `Seller ${id}`,
    email: `${id}@rotasync.test`,
    role: 'Seller',
    permissions,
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

async function seedLocalTables(db: InMemorySqliteDatabase): Promise<void> {
  const now = '2026-12-22T15:00:00.000Z';

  await db.runAsync(
    `INSERT INTO customers (id, name, document, email, phone, city, state, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ['cust-1', 'Cliente Alpha', '12345678000199', 'a@alpha.com', '11999999999', 'São Paulo', 'SP', now, now]
  );

  await db.runAsync(
    `INSERT INTO products (id, sku, name, price, stock_qty, is_active, version, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ['prod-1', 'SKU-001', 'Produto Teste', 25, 100, 1, 1, now, now]
  );

  await db.runAsync(
    `INSERT INTO orders (id, client_request_id, server_id, server_number, customer_id, customer_name, notes, total, sync_status, server_status, last_error, created_at_device, synced_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ['ord-1', 'req-1', null, null, 'cust-1', 'Cliente Alpha', null, 50, 'pending', null, null, now, null]
  );

  await db.runAsync(
    `INSERT INTO order_items (id, order_id, product_id, product_name, quantity, unit_price_snapshot, total)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ['item-1', 'ord-1', 'prod-1', 'Produto Teste', 2, 25, 50]
  );
}

async function countRows(db: InMemorySqliteDatabase, table: string): Promise<number> {
  const row = await db.getFirstAsync<{ count: number }>(
    `SELECT COUNT(*) AS count FROM ${table}`
  );
  return row?.count ?? 0;
}

describe('Mobile permissions sync and selective SQLite invalidation', () => {
  let db: InMemorySqliteDatabase;
  let storage: ISecureTokenStorage;

  beforeEach(async () => {
    db = await createInMemorySqliteDatabase();
    await runMigrations(db);
    storage = createInMemorySecureStorage();
    await seedLocalTables(db);
  });

  afterEach(() => {
    db.close();
    jest.restoreAllMocks();
  });

  it('revoking customers.read clears customers while preserving products, orders, and order_items', async () => {
    const initialUser = makeSeller('seller-1', DEFAULT_SELLER_PERMISSIONS);
    const updatedUser = makeSeller('seller-1', {
      ...DEFAULT_SELLER_PERMISSIONS,
      customers: { read: false, create: false, update: false, delete: false },
    });

    await storage.saveSession('access-1', 'refresh-1', initialUser);

    const mockApi: typeof authApi = {
      loginRequest: jest.fn(),
      refreshRequest: jest.fn(),
      logoutRequest: jest.fn(),
      getMeRequest: jest.fn().mockResolvedValue(updatedUser),
    };

    const service = new SessionService({ storage, db, api: mockApi });
    const result = await service.syncPermissionsFromServer();

    expect(result).toEqual(updatedUser);
    expect(await storage.getUser()).toEqual(updatedUser);
    expect(await storage.getAccessToken()).toBe('access-1');
    expect(await storage.getRefreshToken()).toBe('refresh-1');

    expect(await countRows(db, 'customers')).toBe(0);
    expect(await countRows(db, 'products')).toBe(1);
    expect(await countRows(db, 'orders')).toBe(1);
    expect(await countRows(db, 'order_items')).toBe(1);
  });

  it('revoking products.read clears products while preserving customers, orders, and order_items', async () => {
    const initialUser = makeSeller('seller-1', DEFAULT_SELLER_PERMISSIONS);
    const updatedUser = makeSeller('seller-1', {
      ...DEFAULT_SELLER_PERMISSIONS,
      products: { read: false, create: false, update: false, delete: false },
    });

    await storage.saveSession('access-1', 'refresh-1', initialUser);

    const mockApi: typeof authApi = {
      loginRequest: jest.fn(),
      refreshRequest: jest.fn(),
      logoutRequest: jest.fn(),
      getMeRequest: jest.fn().mockResolvedValue(updatedUser),
    };

    const service = new SessionService({ storage, db, api: mockApi });
    await service.syncPermissionsFromServer();

    expect(await countRows(db, 'customers')).toBe(1);
    expect(await countRows(db, 'products')).toBe(0);
    expect(await countRows(db, 'orders')).toBe(1);
    expect(await countRows(db, 'order_items')).toBe(1);
  });

  it('network error during syncPermissionsFromServer preserves last known permissions and catalog', async () => {
    const initialUser = makeSeller('seller-1', DEFAULT_SELLER_PERMISSIONS);
    await storage.saveSession('access-1', 'refresh-1', initialUser);

    const networkError = new AxiosError('Network Error', AxiosError.ERR_NETWORK);
    const mockApi: typeof authApi = {
      loginRequest: jest.fn(),
      refreshRequest: jest.fn(),
      logoutRequest: jest.fn(),
      getMeRequest: jest.fn().mockRejectedValue(networkError),
    };

    const service = new SessionService({ storage, db, api: mockApi });
    const result = await service.syncPermissionsFromServer();

    expect(result).toBeNull();
    expect(await storage.getUser()).toEqual(initialUser);
    expect(await countRows(db, 'customers')).toBe(1);
    expect(await countRows(db, 'products')).toBe(1);
    expect(await countRows(db, 'orders')).toBe(1);
    expect(await countRows(db, 'order_items')).toBe(1);
  });

  it('logging in with a different user id clears local database for account isolation', async () => {
    const sellerA = makeSeller('seller-a', DEFAULT_SELLER_PERMISSIONS);
    const sellerB = makeSeller('seller-b', DEFAULT_SELLER_PERMISSIONS);
    await storage.saveSession('access-a', 'refresh-a', sellerA);

    const mockApi: typeof authApi = {
      loginRequest: jest.fn().mockResolvedValue({
        accessToken: 'access-b',
        refreshToken: 'refresh-b',
        expiresIn: 900,
        user: sellerB,
      }),
      refreshRequest: jest.fn(),
      logoutRequest: jest.fn(),
      getMeRequest: jest.fn(),
    };

    const service = new SessionService({ storage, db, api: mockApi });
    const loggedIn = await service.login('seller-b@rotasync.test', 'Seller@123');

    expect(loggedIn).toEqual(sellerB);
    expect(await storage.getUser()).toEqual(sellerB);
    expect(await countRows(db, 'customers')).toBe(0);
    expect(await countRows(db, 'products')).toBe(0);
    expect(await countRows(db, 'orders')).toBe(0);
    expect(await countRows(db, 'order_items')).toBe(0);
  });

  it('restoring customers.read allows hasPermission to become true again', async () => {
    const revokedUser = makeSeller('seller-1', {
      ...DEFAULT_SELLER_PERMISSIONS,
      customers: { read: false, create: false, update: false, delete: false },
    });
    const restoredUser = makeSeller('seller-1', DEFAULT_SELLER_PERMISSIONS);

    expect(hasPermission(revokedUser, 'customers', 'read')).toBe(false);

    await storage.saveSession('access-1', 'refresh-1', revokedUser);

    const mockApi: typeof authApi = {
      loginRequest: jest.fn(),
      refreshRequest: jest.fn(),
      logoutRequest: jest.fn(),
      getMeRequest: jest.fn().mockResolvedValue(restoredUser),
    };

    const service = new SessionService({ storage, db, api: mockApi });
    const result = await service.syncPermissionsFromServer();

    expect(hasPermission(result, 'customers', 'read')).toBe(true);
    expect(await storage.getUser()).toEqual(restoredUser);
  });

  it('http-client triggers onForbidden once on 403 without looping', async () => {
    const onForbidden = jest.fn();
    const adapter: AxiosAdapter = async (config) => {
      throw new AxiosError(
        'Forbidden',
        AxiosError.ERR_BAD_REQUEST,
        config,
        undefined,
        makeResponse(config, 403, { title: 'Forbidden' })
      );
    };

    configureHttpAuth({ storage, onForbidden });
    const client = createHttpClient({ baseURL: 'http://test.local/api', adapter });

    await expect(client.get('/customers')).rejects.toBeDefined();
    expect(onForbidden).toHaveBeenCalledTimes(1);
  });
});
