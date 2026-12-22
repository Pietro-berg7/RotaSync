import axios, {
  AxiosHeaders,
  type AxiosError,
  type InternalAxiosRequestConfig,
} from 'axios';

export const REFRESH_TOKEN_STORAGE_KEY = 'rotasync_refresh_token';

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

interface RefreshResponse {
  accessToken: string;
  refreshToken?: string;
}

export interface AuthCallbacks {
  onTokenRefreshed?: (tokens: RefreshResponse) => void;
  onAuthFailure?: () => void;
  onForbidden?: () => void;
}

const SKIP_REFRESH_PATHS = ['/auth/login', '/auth/refresh', '/auth/logout'];

let currentAccessToken: string | null = null;
let authCallbacks: AuthCallbacks = {};
let activeRefreshPromise: Promise<string> | null = null;

export function setAccessToken(token: string | null): void {
  currentAccessToken = token;
}

export function getAccessToken(): string | null {
  return currentAccessToken;
}

export function getStoredRefreshToken(): string | null {
  try {
    return window.localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredRefreshToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Storage may be unavailable in restricted contexts
  }
}

export function configureAuthCallbacks(callbacks: AuthCallbacks): void {
  authCallbacks = callbacks;
}

function shouldSkipRefresh(url?: string): boolean {
  if (!url) return false;
  const path = url.toLowerCase();
  return SKIP_REFRESH_PATHS.some((skipPath) => path.includes(skipPath));
}

function setAuthorizationHeader(config: InternalAxiosRequestConfig, token: string): void {
  if (config.headers instanceof AxiosHeaders) {
    config.headers.set('Authorization', `Bearer ${token}`);
  } else {
    config.headers = new AxiosHeaders(config.headers);
    config.headers.set('Authorization', `Bearer ${token}`);
  }
}

async function performTokenRefresh(): Promise<string> {
  const refreshToken = getStoredRefreshToken();

  if (!refreshToken) {
    setAccessToken(null);
    setStoredRefreshToken(null);
    authCallbacks.onAuthFailure?.();
    throw new Error('Refresh token ausente.');
  }

  try {
    // Use raw axios instance so refresh failures never re-enter httpClient interceptors
    const response = await axios.post<RefreshResponse>('/api/auth/refresh', {
      refreshToken,
    });

    const { accessToken, refreshToken: nextRefreshToken } = response.data;
    if (!accessToken) {
      throw new Error('Resposta de renovação inválida.');
    }

    setAccessToken(accessToken);
    if (nextRefreshToken) {
      setStoredRefreshToken(nextRefreshToken);
    }

    authCallbacks.onTokenRefreshed?.(response.data);
    return accessToken;
  } catch (error) {
    setAccessToken(null);
    setStoredRefreshToken(null);
    authCallbacks.onAuthFailure?.();
    throw error;
  }
}

function getOrStartRefresh(): Promise<string> {
  if (!activeRefreshPromise) {
    activeRefreshPromise = performTokenRefresh().finally(() => {
      activeRefreshPromise = null;
    });
  }
  return activeRefreshPromise;
}

export const httpClient = axios.create({
  baseURL: '/api',
  headers: {
    'Content-Type': 'application/json',
  },
});

httpClient.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) {
    setAuthorizationHeader(config, token);
  }
  return config;
});

httpClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as RetryableRequestConfig | undefined;

    if (error.response?.status === 403) {
      const url = originalRequest?.url?.toLowerCase() ?? '';
      if (!url.includes('/auth/me') && !shouldSkipRefresh(url)) {
        authCallbacks.onForbidden?.();
      }
      return Promise.reject(error);
    }

    if (
      error.response?.status !== 401 ||
      !originalRequest ||
      originalRequest._retry ||
      shouldSkipRefresh(originalRequest.url)
    ) {
      return Promise.reject(error);
    }

    originalRequest._retry = true;

    try {
      const nextAccessToken = await getOrStartRefresh();
      setAuthorizationHeader(originalRequest, nextAccessToken);
      return httpClient(originalRequest);
    } catch {
      return Promise.reject(error);
    }
  },
);
