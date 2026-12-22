import { isNetworkError } from '@/core/api/api-error';
import {
  clearCustomersTable,
  clearLocalDatabase,
  clearProductsTable,
  countPendingOrFailedOrders,
} from '@/core/database/clear-database';
import type { ISqliteDatabase } from '@/core/database/types';
import type { ISecureTokenStorage } from '@/core/storage/secure-storage';

import * as authApi from './auth-api';
import { hasPermission } from './permissions';
import type { LogoutGuardResult, UserIdentity } from './types';

export interface SessionServiceDeps {
  storage: ISecureTokenStorage;
  db: ISqliteDatabase;
  api?: typeof authApi;
}

export class SessionService {
  private readonly storage: ISecureTokenStorage;
  private readonly db: ISqliteDatabase;
  private readonly api: typeof authApi;

  constructor(deps: SessionServiceDeps) {
    this.storage = deps.storage;
    this.db = deps.db;
    this.api = deps.api ?? authApi;
  }

  async login(email: string, password: string): Promise<UserIdentity> {
    const normalizedEmail = email.trim().toLowerCase();
    const response = await this.api.loginRequest({
      email: normalizedEmail,
      password,
    });

    const previousUser = await this.storage.getUser();
    if (previousUser && previousUser.id !== response.user.id) {
      await clearLocalDatabase(this.db);
    }

    await this.storage.saveSession(
      response.accessToken,
      response.refreshToken,
      response.user
    );

    return response.user;
  }

  async syncPermissionsFromServer(): Promise<UserIdentity | null> {
    const [previousUser, accessToken, refreshToken] = await Promise.all([
      this.storage.getUser(),
      this.storage.getAccessToken(),
      this.storage.getRefreshToken(),
    ]);

    if (!accessToken || !refreshToken) {
      return null;
    }

    let nextUser: UserIdentity;
    try {
      nextUser = await this.api.getMeRequest();
    } catch (error) {
      if (isNetworkError(error)) {
        return null;
      }
      throw error;
    }

    const hadCustomersRead = previousUser
      ? hasPermission(previousUser, 'customers', 'read')
      : true;
    const hasCustomersRead = hasPermission(nextUser, 'customers', 'read');
    if (hadCustomersRead && !hasCustomersRead) {
      await clearCustomersTable(this.db);
    }

    const hadProductsRead = previousUser
      ? hasPermission(previousUser, 'products', 'read')
      : true;
    const hasProductsRead = hasPermission(nextUser, 'products', 'read');
    if (hadProductsRead && !hasProductsRead) {
      await clearProductsTable(this.db);
    }

    await this.storage.saveSession(accessToken, refreshToken, nextUser);
    return nextUser;
  }

  async restoreSession(): Promise<UserIdentity | null> {
    const [refreshToken, user] = await Promise.all([
      this.storage.getRefreshToken(),
      this.storage.getUser(),
    ]);

    if (!refreshToken || !user) {
      return null;
    }

    return user;
  }

  async logout(options?: { forceDiscardPending?: boolean }): Promise<LogoutGuardResult> {
    if (!options?.forceDiscardPending) {
      const pendingCount = await countPendingOrFailedOrders(this.db);
      if (pendingCount > 0) {
        return { status: 'pending_orders', pendingCount };
      }
    }

    const refreshToken = await this.storage.getRefreshToken();
    if (refreshToken) {
      try {
        await this.api.logoutRequest(refreshToken);
      } catch {
        // Best-effort remote logout; network errors must not block local sign-out.
      }
    }

    await this.storage.clear();
    await clearLocalDatabase(this.db);

    return { status: 'logged_out' };
  }
}
