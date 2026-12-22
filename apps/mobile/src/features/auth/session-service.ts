import { isNetworkError } from '@/core/api/api-error';
import {
  clearCustomersTable,
  clearLocalDatabase,
  clearProductsTable,
  countPendingOrFailedOrders,
} from '@/core/database/clear-database';
import {
  resolveLocalDataOwner,
  setLocalDataOwner,
} from '@/core/database/local-owner';
import type { ISqliteDatabase } from '@/core/database/types';
import type { ISecureTokenStorage } from '@/core/storage/secure-storage';

import * as authApi from './auth-api';
import { hasPermission } from './permissions';
import { bumpSessionEpoch, getSessionEpoch } from './session-epoch';
import type { LoginResult, LogoutGuardResult, UserIdentity } from './types';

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

  async login(
    email: string,
    password: string,
    options?: { forceDiscardOtherAccount?: boolean }
  ): Promise<LoginResult> {
    const normalizedEmail = email.trim().toLowerCase();
    const response = await this.api.loginRequest({
      email: normalizedEmail,
      password,
    });

    const previousSecureUser = await this.storage.getUser();
    const owner = await resolveLocalDataOwner(this.db, previousSecureUser);
    const pendingCount = await countPendingOrFailedOrders(this.db);

    const hasAccountMismatch =
      (owner.status === 'known' && owner.ownerId !== response.user.id) ||
      owner.status === 'unknown';

    if (hasAccountMismatch) {
      const mustConfirm = pendingCount > 0 || owner.status === 'unknown';
      if (mustConfirm && !options?.forceDiscardOtherAccount) {
        try {
          await this.api.logoutRequest(response.refreshToken);
        } catch {
          // Best-effort remote logout for the unused session token.
        }
        return {
          status: 'account_conflict',
          previousOwnerEmail: owner.status === 'known' ? owner.ownerEmail : null,
          pendingCount,
        };
      }

      await clearLocalDatabase(this.db);
    }

    bumpSessionEpoch();

    await setLocalDataOwner(this.db, response.user.id, response.user.email);

    if (!hasPermission(response.user, 'customers', 'read')) {
      await clearCustomersTable(this.db);
    }
    if (!hasPermission(response.user, 'products', 'read')) {
      await clearProductsTable(this.db);
    }

    await this.storage.saveSession(
      response.accessToken,
      response.refreshToken,
      response.user
    );

    return { status: 'authenticated', user: response.user };
  }

  async syncPermissionsFromServer(): Promise<UserIdentity | null> {
    const epoch = getSessionEpoch();
    const previousUser = await this.storage.getUser();
    const hasRefresh = await this.storage.getRefreshToken();

    if (!hasRefresh) {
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

    if (getSessionEpoch() !== epoch) {
      return null;
    }

    const currentRefresh = await this.storage.getRefreshToken();
    if (!currentRefresh) {
      return null;
    }

    if (previousUser && previousUser.id !== nextUser.id) {
      return null;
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

    await this.storage.saveUser(nextUser);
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

    await resolveLocalDataOwner(this.db, user);
    return user;
  }

  async logout(options?: { forceDiscardPending?: boolean }): Promise<LogoutGuardResult> {
    if (!options?.forceDiscardPending) {
      const pendingCount = await countPendingOrFailedOrders(this.db);
      if (pendingCount > 0) {
        return { status: 'pending_orders', pendingCount };
      }
    }

    bumpSessionEpoch();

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
