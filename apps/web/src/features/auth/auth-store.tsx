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
import { queryClient } from '../../app/query-client';
import {
  configureAuthCallbacks,
  getStoredRefreshToken,
  setAccessToken,
  setStoredRefreshToken,
} from '../../shared/api/http-client';
import type { UserIdentity } from '../../shared/types/api.types';
import {
  loginRequest,
  logoutRequest,
  meRequest,
  refreshRequest,
} from './auth-api';
import {
  hasPermission,
  PERMISSION_RESOURCES,
  type PermissionAction,
  type PermissionResource,
} from './permissions';
import type { AuthContextValue, LoginRequest } from './types';

const PERMISSION_REFRESH_THROTTLE_MS = 2_000;

const AuthContext = createContext<AuthContextValue | null>(null);

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<UserIdentity | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const bootstrapStartedRef = useRef(false);
  const userRef = useRef<UserIdentity | null>(null);
  const lastRefreshAtRef = useRef(0);
  const activeRefreshPromiseRef = useRef<Promise<UserIdentity | null> | null>(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setStoredRefreshToken(null);
    userRef.current = null;
    setUser(null);
  }, []);

  const refreshPermissions = useCallback(async (): Promise<UserIdentity | null> => {
    if (!userRef.current) {
      return null;
    }

    if (activeRefreshPromiseRef.current) {
      return activeRefreshPromiseRef.current;
    }

    const now = Date.now();
    if (now - lastRefreshAtRef.current < PERMISSION_REFRESH_THROTTLE_MS) {
      return userRef.current;
    }

    lastRefreshAtRef.current = now;

    const promise = (async () => {
      try {
        const previousUser = userRef.current;
        const nextUser = await meRequest();

        if (previousUser) {
          for (const resource of PERMISSION_RESOURCES) {
            const hadRead = hasPermission(previousUser, resource, 'read');
            const hasRead = hasPermission(nextUser, resource, 'read');
            if (hadRead && !hasRead) {
              queryClient.removeQueries({ queryKey: [resource] });
            }
          }
        }

        userRef.current = nextUser;
        setUser(nextUser);
        return nextUser;
      } catch {
        return userRef.current;
      } finally {
        activeRefreshPromiseRef.current = null;
      }
    })();

    activeRefreshPromiseRef.current = promise;
    return promise;
  }, []);

  useEffect(() => {
    configureAuthCallbacks({
      onAuthFailure: () => {
        userRef.current = null;
        setUser(null);
      },
      onForbidden: () => {
        void refreshPermissions();
      },
    });
  }, [refreshPermissions]);

  useEffect(() => {
    if (!user) {
      return;
    }

    const handleFocus = () => {
      void refreshPermissions();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void refreshPermissions();
      }
    };

    window.addEventListener('focus', handleFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('focus', handleFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [user, refreshPermissions]);

  useEffect(() => {
    if (bootstrapStartedRef.current) {
      return;
    }
    bootstrapStartedRef.current = true;

    const storedRefreshToken = getStoredRefreshToken();
    if (!storedRefreshToken) {
      setIsBootstrapping(false);
      return;
    }

    const bootstrapSession = async () => {
      try {
        const tokens = await refreshRequest({
          refreshToken: storedRefreshToken,
        });
        setAccessToken(tokens.accessToken);
        if (tokens.refreshToken) {
          setStoredRefreshToken(tokens.refreshToken);
        }

        const currentUser = await meRequest();
        userRef.current = currentUser;
        setUser(currentUser);
      } catch {
        clearSession();
      } finally {
        setIsBootstrapping(false);
      }
    };

    void bootstrapSession();
  }, [clearSession]);

  const login = useCallback(async (credentials: LoginRequest) => {
    const response = await loginRequest(credentials);
    setAccessToken(response.accessToken);
    setStoredRefreshToken(response.refreshToken);
    userRef.current = response.user;
    setUser(response.user);
    lastRefreshAtRef.current = Date.now();
  }, []);

  const logout = useCallback(async () => {
    const storedRefreshToken = getStoredRefreshToken();
    try {
      if (storedRefreshToken) {
        await logoutRequest({ refreshToken: storedRefreshToken });
      }
    } catch {
      // Logout should always clear local session even if the server call fails
    } finally {
      clearSession();
    }
  }, [clearSession]);

  const can = useCallback(
    (resource: PermissionResource, action: PermissionAction) =>
      hasPermission(user, resource, action),
    [user],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      isBootstrapping,
      isAdmin: user?.role === 'Admin',
      can,
      refreshPermissions,
      login,
      logout,
    }),
    [user, isBootstrapping, can, refreshPermissions, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth deve ser utilizado dentro de um AuthProvider.');
  }
  return context;
}
