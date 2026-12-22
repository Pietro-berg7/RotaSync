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
import type { AuthContextValue, LoginRequest } from './types';

const AuthContext = createContext<AuthContextValue | null>(null);

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const [user, setUser] = useState<UserIdentity | null>(null);
  const [isBootstrapping, setIsBootstrapping] = useState(true);
  const bootstrapStartedRef = useRef(false);

  const clearSession = useCallback(() => {
    setAccessToken(null);
    setStoredRefreshToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    configureAuthCallbacks({
      onAuthFailure: () => {
        setUser(null);
      },
    });
  }, []);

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
    setUser(response.user);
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

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      isAuthenticated: Boolean(user),
      isBootstrapping,
      isAdmin: user?.role === 'Admin',
      login,
      logout,
    }),
    [user, isBootstrapping, login, logout],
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
