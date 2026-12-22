import axios, {
  AxiosHeaders,
  type AxiosAdapter,
  type AxiosError,
  type AxiosInstance,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from 'axios';

import { env } from '@/core/config/env';
import type { ISecureTokenStorage } from '@/core/storage/secure-storage';
import { getSessionEpoch } from '@/features/auth/session-epoch';
import type { AuthResponse } from '@/features/auth/types';

import { isNetworkError } from './api-error';

export interface HttpAuthConfig {
  storage: ISecureTokenStorage;
  onSessionExpired?: () => void;
  onTokensRefreshed?: (tokens: { accessToken: string; refreshToken: string }) => void;
  onForbidden?: () => void;
}

export interface CreateHttpClientOptions {
  baseURL?: string;
  adapter?: AxiosAdapter;
}

interface RetryableRequestConfig extends InternalAxiosRequestConfig {
  _retry?: boolean;
}

const DEFAULT_TIMEOUT_MS = 15000;
const SKIP_REFRESH_PATHS = ['/auth/login', '/auth/refresh', '/auth/logout'];

let authConfig: HttpAuthConfig | null = null;
let activeRefreshPromise: Promise<string> | null = null;

export function configureHttpAuth(config: HttpAuthConfig): void {
  authConfig = config;
  activeRefreshPromise = null;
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

function buildRefreshUrl(baseURL?: string): string {
  const normalizedBase = (baseURL ?? env.apiBaseUrl).replace(/\/+$/, '');
  return `${normalizedBase}/auth/refresh`;
}

async function expireSession(config: HttpAuthConfig, epoch: number): Promise<void> {
  if (getSessionEpoch() !== epoch) {
    return;
  }
  await config.storage.clear();
  config.onSessionExpired?.();
}

async function performTokenRefresh(
  config: HttpAuthConfig,
  baseURL?: string,
  adapter?: AxiosAdapter
): Promise<string> {
  const epoch = getSessionEpoch();
  const refreshToken = await config.storage.getRefreshToken();

  if (!refreshToken) {
    await expireSession(config, epoch);
    throw new Error('Refresh token ausente.');
  }

  try {
    const requestConfig: AxiosRequestConfig = {
      timeout: DEFAULT_TIMEOUT_MS,
      headers: { 'Content-Type': 'application/json' },
      ...(adapter ? { adapter } : {}),
    };

    // Use raw axios instance so refresh failures never re-enter httpClient interceptors
    const response = await axios.post<AuthResponse>(
      buildRefreshUrl(baseURL),
      { refreshToken },
      requestConfig
    );

    if (getSessionEpoch() !== epoch) {
      throw new Error('Sessão alterada durante a renovação.');
    }

    const { accessToken, refreshToken: nextRefreshToken } = response.data ?? {};
    if (!accessToken || !nextRefreshToken) {
      await expireSession(config, epoch);
      throw new Error('Resposta de renovação inválida.');
    }

    await config.storage.updateTokens(accessToken, nextRefreshToken);
    config.onTokensRefreshed?.({ accessToken, refreshToken: nextRefreshToken });

    return accessToken;
  } catch (error) {
    if (isNetworkError(error)) {
      // Offline / timeout: keep stored tokens intact so the user can continue working offline
      throw error;
    }

    if (axios.isAxiosError(error)) {
      const status = error.response?.status;
      if (status === 401 || status === 403) {
        await expireSession(config, epoch);
      }
    }

    throw error;
  }
}

function getOrStartRefresh(
  config: HttpAuthConfig,
  baseURL?: string,
  adapter?: AxiosAdapter
): Promise<string> {
  if (!activeRefreshPromise) {
    activeRefreshPromise = performTokenRefresh(config, baseURL, adapter).finally(() => {
      activeRefreshPromise = null;
    });
  }

  return activeRefreshPromise;
}

export function createHttpClient(options: CreateHttpClientOptions = {}): AxiosInstance {
  const instance = axios.create({
    baseURL: options.baseURL ?? env.apiBaseUrl,
    timeout: DEFAULT_TIMEOUT_MS,
    headers: {
      'Content-Type': 'application/json',
    },
    ...(options.adapter ? { adapter: options.adapter } : {}),
  });

  instance.interceptors.request.use(async (config) => {
    const token = await authConfig?.storage.getAccessToken();
    if (token) {
      setAuthorizationHeader(config, token);
    }
    return config;
  });

  instance.interceptors.response.use(
    (response) => response,
    async (error: AxiosError) => {
      const originalRequest = error.config as RetryableRequestConfig | undefined;

      if (error.response?.status === 403) {
        authConfig?.onForbidden?.();
        return Promise.reject(error);
      }

      if (
        !authConfig ||
        error.response?.status !== 401 ||
        !originalRequest ||
        originalRequest._retry ||
        shouldSkipRefresh(originalRequest.url)
      ) {
        return Promise.reject(error);
      }

      originalRequest._retry = true;

      try {
        const nextAccessToken = await getOrStartRefresh(
          authConfig,
          options.baseURL ?? env.apiBaseUrl,
          options.adapter
        );
        setAuthorizationHeader(originalRequest, nextAccessToken);
        return instance(originalRequest);
      } catch {
        return Promise.reject(error);
      }
    }
  );

  return instance;
}

export const httpClient = createHttpClient();
