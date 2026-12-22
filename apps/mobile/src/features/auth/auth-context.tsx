import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState, type AppStateStatus } from 'react-native';

import { configureHttpAuth } from '@/core/api/http-client';
import type { ISqliteDatabase } from '@/core/database/types';
import { createExpoSecureStorage } from '@/core/storage/secure-storage';
import { CatalogSyncService } from '@/features/sync/catalog-sync-service';
import { OrderStatusSyncService } from '@/features/sync/order-status-sync-service';
import { OrderSyncService } from '@/features/sync/order-sync-service';
import { SyncEngine, type SyncAllResult } from '@/features/sync/sync-engine';
import { useDatabase } from '@/providers/database-provider';
import { useNetwork } from '@/providers/network-provider';

import {
  hasPermission,
  type PermissionAction,
  type PermissionResource,
} from './permissions';
import { bumpSessionEpoch, getSessionEpoch } from './session-epoch';
import { SessionService } from './session-service';
import type { LoginResult, LogoutGuardResult, UserIdentity } from './types';

export interface AuthContextValue {
  user: UserIdentity | null;
  isLoading: boolean;
  sessionExpiredMessage: string | null;
  clearSessionExpiredMessage: () => void;
  login: (
    email: string,
    password: string,
    options?: { forceDiscardOtherAccount?: boolean }
  ) => Promise<LoginResult>;
  logout: (options?: { forceDiscardPending?: boolean }) => Promise<LogoutGuardResult>;
  can: (resource: PermissionResource, action: PermissionAction) => boolean;
  refreshPermissions: () => Promise<void>;
  db: ISqliteDatabase | null;
  catalogSyncService: CatalogSyncService | null;
  syncEngine: SyncEngine | null;
  syncRevision: number;
  isSyncing: boolean;
  lastSyncResult: SyncAllResult | null;
  notifyDataChanged: () => void;
  triggerSync: () => Promise<SyncAllResult>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const SESSION_EXPIRED_MESSAGE = 'Sua sessão expirou. Faça login novamente.';
const PERMISSIONS_REFRESH_THROTTLE_MS = 2000;

export interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const { db, ready } = useDatabase();
  const { isOnline } = useNetwork();
  const [user, setUser] = useState<UserIdentity | null>(null);
  const [isRestoring, setIsRestoring] = useState(true);
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState<string | null>(null);
  const [syncRevision, setSyncRevision] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncResult, setLastSyncResult] = useState<SyncAllResult | null>(null);

  const isOnlineRef = useRef(isOnline);
  const prevIsOnlineRef = useRef<boolean | null>(null);
  const refreshInFlightRef = useRef<Promise<void> | null>(null);
  const lastRefreshAtRef = useRef<number>(0);

  useEffect(() => {
    isOnlineRef.current = isOnline;
  }, [isOnline]);

  const storage = useMemo(() => createExpoSecureStorage(), []);

  const sessionService = useMemo(
    () => (db ? new SessionService({ storage, db }) : null),
    [db, storage]
  );

  const catalogSyncService = useMemo(
    () => (db ? new CatalogSyncService({ db }) : null),
    [db]
  );

  const clearSessionExpiredMessage = useCallback(() => {
    setSessionExpiredMessage(null);
  }, []);

  const notifyDataChanged = useCallback(() => {
    setSyncRevision((prev) => prev + 1);
  }, []);

  const refreshPermissions = useCallback(async (): Promise<void> => {
    if (!sessionService || !isOnlineRef.current) {
      return;
    }

    if (refreshInFlightRef.current) {
      return refreshInFlightRef.current;
    }

    const now = Date.now();
    if (now - lastRefreshAtRef.current < PERMISSIONS_REFRESH_THROTTLE_MS) {
      return;
    }

    lastRefreshAtRef.current = now;
    const epoch = getSessionEpoch();
    const promise = (async () => {
      try {
        const updatedUser = await sessionService.syncPermissionsFromServer();
        if (updatedUser && getSessionEpoch() === epoch) {
          setUser(updatedUser);
        }
      } catch {
        // Keep last known user/permissions on transient failures.
      } finally {
        refreshInFlightRef.current = null;
      }
    })();

    refreshInFlightRef.current = promise;
    return promise;
  }, [sessionService]);

  const can = useCallback(
    (resource: PermissionResource, action: PermissionAction): boolean =>
      hasPermission(user, resource, action),
    [user]
  );

  const orderSyncService = useMemo(
    () =>
      db
        ? new OrderSyncService({
            db,
            onForbidden: () => refreshPermissions(),
          })
        : null,
    [db, refreshPermissions]
  );

  const orderStatusSyncService = useMemo(
    () => (db ? new OrderStatusSyncService({ db }) : null),
    [db]
  );

  const syncEngine = useMemo(
    () =>
      db && catalogSyncService && orderSyncService && orderStatusSyncService
        ? new SyncEngine({
            db,
            catalogSyncService,
            orderSyncService,
            orderStatusSyncService,
            refreshPermissions,
          })
        : null,
    [db, catalogSyncService, orderSyncService, orderStatusSyncService, refreshPermissions]
  );

  const triggerSync = useCallback(async (): Promise<SyncAllResult> => {
    if (!syncEngine || !user) {
      return {
        skippedOffline: true,
        queue: null,
        catalog: null,
        serverOrdersCount: 0,
        blockedByCreatePermission: false,
        error: null,
      };
    }

    setIsSyncing(true);
    try {
      const result = await syncEngine.syncAll({
        ownerUserId: user.id,
        isOnline: isOnlineRef.current,
        canCreateOrders: can('orders', 'create'),
        canReadOrders: can('orders', 'read'),
      });
      setLastSyncResult(result);
      return result;
    } finally {
      setIsSyncing(false);
      setSyncRevision((prev) => prev + 1);
    }
  }, [syncEngine, user, can]);

  useEffect(() => {
    const wasOnline = prevIsOnlineRef.current;
    prevIsOnlineRef.current = isOnline;

    if (wasOnline === false && isOnline && user && syncEngine) {
      void triggerSync();
    }
  }, [isOnline, user, syncEngine, triggerSync]);

  useEffect(() => {
    configureHttpAuth({
      storage,
      onSessionExpired: () => {
        bumpSessionEpoch();
        setUser(null);
        setSessionExpiredMessage(SESSION_EXPIRED_MESSAGE);
      },
      onForbidden: () => {
        void refreshPermissions();
      },
    });
  }, [storage, refreshPermissions]);

  useEffect(() => {
    let active = true;

    if (!ready || !sessionService) {
      return;
    }

    async function restore() {
      try {
        const restoredUser = await sessionService!.restoreSession();
        if (!active) return;
        setUser(restoredUser);
        if (restoredUser && isOnlineRef.current) {
          void refreshPermissions();
        }
      } catch {
        if (!active) return;
        setUser(null);
      } finally {
        if (active) {
          setIsRestoring(false);
        }
      }
    }

    void restore();

    return () => {
      active = false;
    };
  }, [ready, sessionService, refreshPermissions]);

  useEffect(() => {
    if (!user) {
      return;
    }

    const handleAppStateChange = (nextState: AppStateStatus) => {
      if (nextState === 'active' && isOnlineRef.current) {
        void refreshPermissions();
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => {
      subscription.remove();
    };
  }, [user, refreshPermissions]);

  const login = useCallback(
    async (
      email: string,
      password: string,
      options?: { forceDiscardOtherAccount?: boolean }
    ): Promise<LoginResult> => {
      if (!sessionService) {
        throw new Error('Banco de dados local ainda não está pronto.');
      }

      const result = await sessionService.login(email, password, options);
      if (result.status === 'authenticated') {
        setSessionExpiredMessage(null);
        setUser(result.user);
      }
      return result;
    },
    [sessionService]
  );

  const logout = useCallback(
    async (options?: { forceDiscardPending?: boolean }): Promise<LogoutGuardResult> => {
      if (!sessionService) {
        throw new Error('Banco de dados local ainda não está pronto.');
      }

      const result = await sessionService.logout(options);
      if (result.status === 'logged_out') {
        setSessionExpiredMessage(null);
        setUser(null);
      }
      return result;
    },
    [sessionService]
  );

  const isLoading = !ready || isRestoring;

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isLoading,
      sessionExpiredMessage,
      clearSessionExpiredMessage,
      login,
      logout,
      can,
      refreshPermissions,
      db,
      catalogSyncService,
      syncEngine,
      syncRevision,
      isSyncing,
      lastSyncResult,
      notifyDataChanged,
      triggerSync,
    }),
    [
      user,
      isLoading,
      sessionExpiredMessage,
      clearSessionExpiredMessage,
      login,
      logout,
      can,
      refreshPermissions,
      db,
      catalogSyncService,
      syncEngine,
      syncRevision,
      isSyncing,
      lastSyncResult,
      notifyDataChanged,
      triggerSync,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth deve ser usado dentro de AuthProvider.');
  }
  return context;
}
