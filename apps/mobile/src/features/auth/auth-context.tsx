import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { configureHttpAuth } from '@/core/api/http-client';
import type { ISqliteDatabase } from '@/core/database/types';
import { createExpoSecureStorage } from '@/core/storage/secure-storage';
import { CatalogSyncService } from '@/features/sync/catalog-sync-service';
import { useDatabase } from '@/providers/database-provider';

import { SessionService } from './session-service';
import type { LogoutGuardResult, UserIdentity } from './types';

export interface AuthContextValue {
  user: UserIdentity | null;
  isLoading: boolean;
  sessionExpiredMessage: string | null;
  clearSessionExpiredMessage: () => void;
  login: (email: string, password: string) => Promise<UserIdentity>;
  logout: (options?: { forceDiscardPending?: boolean }) => Promise<LogoutGuardResult>;
  db: ISqliteDatabase | null;
  catalogSyncService: CatalogSyncService | null;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

const SESSION_EXPIRED_MESSAGE = 'Sua sessão expirou. Faça login novamente.';

export interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const { db, ready } = useDatabase();
  const [user, setUser] = useState<UserIdentity | null>(null);
  const [isRestoring, setIsRestoring] = useState(true);
  const [sessionExpiredMessage, setSessionExpiredMessage] = useState<string | null>(null);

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

  useEffect(() => {
    configureHttpAuth({
      storage,
      onSessionExpired: () => {
        setUser(null);
        setSessionExpiredMessage(SESSION_EXPIRED_MESSAGE);
      },
    });
  }, [storage]);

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
  }, [ready, sessionService]);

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
