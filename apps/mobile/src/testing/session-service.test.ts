import {
  AxiosError,
  AxiosHeaders,
  type AxiosAdapter,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from 'axios';

import { configureHttpAuth, createHttpClient } from '@/core/api/http-client';
import { runMigrations } from '@/core/database/migrations';
import type { ISecureTokenStorage } from '@/core/storage/secure-storage';
import * as authApi from '@/features/auth/auth-api';
import { resetSessionEpochForTests } from '@/features/auth/session-epoch';
import { SessionService } from '@/features/auth/session-service';
import type { AuthResponse, UserIdentity } from '@/features/auth/types';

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
  data: unknown = { title: 'Error' }
): AxiosError {
  return new AxiosError(
    `Request failed with status code ${status}`,
    AxiosError.ERR_BAD_REQUEST,
    config,
    undefined,
    makeResponse(config, status, data)
  );
}

function makeNetworkError(config: InternalAxiosRequestConfig): AxiosError {
  return new AxiosError('Network Error', AxiosError.ERR_NETWORK, config);
}

const sampleUser: UserIdentity = {
  id: 'user-1',
  name: 'Vendedor Teste',
  email: 'vendedor@rotasync.test',
  role: 'Seller',
};

const sampleAuthResponse: AuthResponse = {
  accessToken: 'access-1',
  refreshToken: 'refresh-1',
  expiresIn: 900,
  user: sampleUser,
};

async function insertLocalFixtures(
  db: InMemorySqliteDatabase,
  syncStatus: 'pending' | 'failed' | 'synced' = 'synced'
): Promise<void> {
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
    ['ord-1', 'req-1', null, null, 'cust-1', 'Cliente Alpha', null, 50, syncStatus, null, null, now, null]
  );

  await db.runAsync(
    `INSERT INTO order_items (id, order_id, product_id, product_name, quantity, unit_price_snapshot, total)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ['item-1', 'ord-1', 'prod-1', 'Produto Teste', 2, 25, 50]
  );
}

describe('SessionService and single-flight HTTP auth', () => {
  let db: InMemorySqliteDatabase;
  let storage: ISecureTokenStorage;

  beforeEach(async () => {
    resetSessionEpochForTests();
    db = await createInMemorySqliteDatabase();
    await runMigrations(db);
    storage = createInMemorySecureStorage();
  });

  afterEach(() => {
    db?.close();
    jest.restoreAllMocks();
  });

  it('login stores accessToken, refreshToken, and user in SecureStore', async () => {
    const mockApi: typeof authApi = {
      loginRequest: jest.fn().mockResolvedValue(sampleAuthResponse),
      refreshRequest: jest.fn(),
      logoutRequest: jest.fn(),
      getMeRequest: jest.fn(),
    };

    const service = new SessionService({ storage, db, api: mockApi });
    const result = await service.login('  Vendedor@RotaSync.Test ', 'secret123');

    expect(mockApi.loginRequest).toHaveBeenCalledWith({
      email: 'vendedor@rotasync.test',
      password: 'secret123',
    });
    expect(result).toEqual({ status: 'authenticated', user: sampleUser });
    await expect(storage.getAccessToken()).resolves.toBe('access-1');
    await expect(storage.getRefreshToken()).resolves.toBe('refresh-1');
    await expect(storage.getUser()).resolves.toEqual(sampleUser);
  });

  it('runs exactly ONE POST /auth/refresh for two simultaneous 401 responses and retries both', async () => {
    await storage.saveSession('expired-token', 'refresh-1', sampleUser);

    let refreshCallCount = 0;
    const onTokensRefreshed = jest.fn();
    const onSessionExpired = jest.fn();

    const adapter: AxiosAdapter = async (config) => {
      const url = config.url ?? '';
      const authHeader =
        config.headers instanceof AxiosHeaders
          ? String(config.headers.get('Authorization') ?? '')
          : String((config.headers as Record<string, unknown> | undefined)?.Authorization ?? '');

      if (url.endsWith('/auth/refresh')) {
        refreshCallCount += 1;
        await new Promise((resolve) => setTimeout(resolve, 20));
        return makeResponse(config, 200, {
          accessToken: 'new-access-token',
          refreshToken: 'new-refresh-token',
          expiresIn: 900,
          user: sampleUser,
        });
      }

      if (authHeader === 'Bearer new-access-token') {
        return makeResponse(config, 200, { ok: true, url });
      }

      throw makeHttpError(config, 401);
    };

    configureHttpAuth({ storage, onTokensRefreshed, onSessionExpired });
    const client = createHttpClient({ baseURL: 'http://test.local/api', adapter });

    const [resA, resB] = await Promise.all([
      client.get('/products'),
      client.get('/customers'),
    ]);

    expect(refreshCallCount).toBe(1);
    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);
    expect(onSessionExpired).not.toHaveBeenCalled();
    expect(onTokensRefreshed).toHaveBeenCalledWith({
      accessToken: 'new-access-token',
      refreshToken: 'new-refresh-token',
    });
    await expect(storage.getAccessToken()).resolves.toBe('new-access-token');
    await expect(storage.getRefreshToken()).resolves.toBe('new-refresh-token');
  });

  it('definitive 401 on refresh clears SecureStore and invokes onSessionExpired without clearing SQLite', async () => {
    await insertLocalFixtures(db, 'pending');
    await storage.saveSession('expired-token', 'refresh-1', sampleUser);

    const onSessionExpired = jest.fn();

    const adapter: AxiosAdapter = async (config) => {
      if ((config.url ?? '').endsWith('/auth/refresh')) {
        throw makeHttpError(config, 401, { title: 'Unauthorized' });
      }
      throw makeHttpError(config, 401);
    };

    configureHttpAuth({ storage, onSessionExpired });
    const client = createHttpClient({ baseURL: 'http://test.local/api', adapter });

    await expect(client.get('/orders')).rejects.toBeDefined();

    expect(onSessionExpired).toHaveBeenCalledTimes(1);
    await expect(storage.getAccessToken()).resolves.toBeNull();
    await expect(storage.getRefreshToken()).resolves.toBeNull();
    await expect(storage.getUser()).resolves.toBeNull();

    const ordersCount = await db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM orders`
    );
    expect(ordersCount?.count).toBe(1);
  });

  it('network error on refresh does NOT clear SecureStore and does NOT invoke onSessionExpired', async () => {
    await storage.saveSession('expired-token', 'refresh-1', sampleUser);

    const onSessionExpired = jest.fn();

    const adapter: AxiosAdapter = async (config) => {
      if ((config.url ?? '').endsWith('/auth/refresh')) {
        throw makeNetworkError(config);
      }
      throw makeHttpError(config, 401);
    };

    configureHttpAuth({ storage, onSessionExpired });
    const client = createHttpClient({ baseURL: 'http://test.local/api', adapter });

    await expect(client.get('/products')).rejects.toBeDefined();

    expect(onSessionExpired).not.toHaveBeenCalled();
    await expect(storage.getAccessToken()).resolves.toBe('expired-token');
    await expect(storage.getRefreshToken()).resolves.toBe('refresh-1');
    await expect(storage.getUser()).resolves.toEqual(sampleUser);
  });

  it('logout with no pending orders calls POST /auth/logout, clears SecureStore, and clears all 5 SQLite tables', async () => {
    await insertLocalFixtures(db, 'synced');
    await storage.saveSession('access-1', 'refresh-1', sampleUser);

    const mockApi: typeof authApi = {
      loginRequest: jest.fn(),
      refreshRequest: jest.fn(),
      logoutRequest: jest.fn().mockRejectedValue(new Error('offline')),
      getMeRequest: jest.fn(),
    };

    const service = new SessionService({ storage, db, api: mockApi });
    const result = await service.logout();

    expect(result).toEqual({ status: 'logged_out' });
    expect(mockApi.logoutRequest).toHaveBeenCalledWith('refresh-1');
    await expect(storage.getAccessToken()).resolves.toBeNull();
    await expect(storage.getRefreshToken()).resolves.toBeNull();
    await expect(storage.getUser()).resolves.toBeNull();

    for (const table of ['customers', 'products', 'orders', 'order_items', 'sync_meta']) {
      const row = await db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) AS count FROM ${table}`
      );
      expect(row?.count).toBe(0);
    }
  });

  it('logout with a pending order returns pending_orders and preserves SecureStore and SQLite', async () => {
    await insertLocalFixtures(db, 'pending');
    await storage.saveSession('access-1', 'refresh-1', sampleUser);

    const mockApi: typeof authApi = {
      loginRequest: jest.fn(),
      refreshRequest: jest.fn(),
      logoutRequest: jest.fn(),
      getMeRequest: jest.fn(),
    };

    const service = new SessionService({ storage, db, api: mockApi });
    const result = await service.logout();

    expect(result).toEqual({ status: 'pending_orders', pendingCount: 1 });
    expect(mockApi.logoutRequest).not.toHaveBeenCalled();
    await expect(storage.getRefreshToken()).resolves.toBe('refresh-1');

    const ordersCount = await db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM orders`
    );
    expect(ordersCount?.count).toBe(1);
  });

  it('logout with forceDiscardPending clears SecureStore and SQLite even with pending orders', async () => {
    await insertLocalFixtures(db, 'failed');
    await storage.saveSession('access-1', 'refresh-1', sampleUser);

    const mockApi: typeof authApi = {
      loginRequest: jest.fn(),
      refreshRequest: jest.fn(),
      logoutRequest: jest.fn().mockResolvedValue(undefined),
      getMeRequest: jest.fn(),
    };

    const service = new SessionService({ storage, db, api: mockApi });
    const result = await service.logout({ forceDiscardPending: true });

    expect(result).toEqual({ status: 'logged_out' });
    expect(mockApi.logoutRequest).toHaveBeenCalledWith('refresh-1');
    await expect(storage.getRefreshToken()).resolves.toBeNull();

    const ordersCount = await db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM orders`
    );
    expect(ordersCount?.count).toBe(0);
  });

  it('stale /auth/refresh resolving after logout does NOT restore tokens or invoke onTokensRefreshed', async () => {
    await storage.saveSession('expired-token', 'refresh-1', sampleUser);

    const onTokensRefreshed = jest.fn();
    const onSessionExpired = jest.fn();

    let resolveRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => {
      resolveRefresh = resolve;
    });
    let markRefreshStarted!: () => void;
    const refreshStarted = new Promise<void>((resolve) => {
      markRefreshStarted = resolve;
    });

    const adapter: AxiosAdapter = async (config) => {
      const url = config.url ?? '';
      if (url.endsWith('/auth/refresh')) {
        markRefreshStarted();
        await refreshGate;
        return makeResponse(config, 200, {
          accessToken: 'stale-new-access',
          refreshToken: 'stale-new-refresh',
          expiresIn: 900,
          user: sampleUser,
        });
      }

      throw makeHttpError(config, 401);
    };

    configureHttpAuth({ storage, onTokensRefreshed, onSessionExpired });
    const client = createHttpClient({ baseURL: 'http://test.local/api', adapter });

    const requestPromise = client.get('/products');
    await refreshStarted;

    const mockApi: typeof authApi = {
      loginRequest: jest.fn(),
      refreshRequest: jest.fn(),
      logoutRequest: jest.fn().mockResolvedValue(undefined),
      getMeRequest: jest.fn(),
    };
    const service = new SessionService({ storage, db, api: mockApi });
    await service.logout({ forceDiscardPending: true });

    resolveRefresh();
    await expect(requestPromise).rejects.toBeDefined();

    expect(onTokensRefreshed).not.toHaveBeenCalled();
    expect(onSessionExpired).not.toHaveBeenCalled();
    await expect(storage.getAccessToken()).resolves.toBeNull();
    await expect(storage.getRefreshToken()).resolves.toBeNull();
    await expect(storage.getUser()).resolves.toBeNull();
  });
});
