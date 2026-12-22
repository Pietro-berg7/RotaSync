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
import { useDatabase } from '@/providers/database-provider';
import { useNetwork } from '@/providers/network-provider';

import {
  hasPermission,
  type PermissionAction,
  type PermissionResource,
} from './permissions';
import { SessionService } from './session-service';
import type { LogoutGuardResult, UserIdentity } from './types';

export interface AuthContextValue {
  user: UserIdentity | null;
  isLoading: boolean;
  sessionExpiredMessage: string | null;
  clearSessionExpiredMessage: () => void;
  login: (email: string, password: string) => Promise<UserIdentity>;
  logout: (options?: { forceDiscardPending?: boolean }) => Promise<LogoutGuardResult>;
  can: (resource: PermissionResource, action: PermissionAction) => boolean;
  refreshPermissions: () => Promise<void>;
  db: ISqliteDatabase | null;
  catalogSyncService: CatalogSyncService | null;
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

  const isOnlineRef = useRef(isOnline);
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
    const promise = (async () => {
      try {
        const updatedUser = await sessionService.syncPermissionsFromServer();
        if (updatedUser) {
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

  useEffect(() => {
    configureHttpAuth({
      storage,
      onSessionExpired: () => {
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
    async (email: string, password: string): Promise<UserIdentity> => {
      if (!sessionService) {
        throw new Error('Banco de dados local ainda não está pronto.');
      }

      const authenticatedUser = await sessionService.login(email, password);
      setSessionExpiredMessage(null);
      setUser(authenticatedUser);
      return authenticatedUser;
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
