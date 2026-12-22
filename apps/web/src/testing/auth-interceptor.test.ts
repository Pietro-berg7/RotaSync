import axios, { type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  configureAuthCallbacks,
  httpClient,
  REFRESH_TOKEN_STORAGE_KEY,
  setAccessToken,
  setStoredRefreshToken,
} from '../shared/api/http-client';

function makeResponse(config: InternalAxiosRequestConfig, status: number, data: unknown) {
  return {
    data,
    status,
    statusText: String(status),
    headers: {},
    config,
  };
}

describe('httpClient single-flight 401 refresh interceptor', () => {
  beforeEach(() => {
    window.localStorage.clear();
    setAccessToken('expired-token');
    setStoredRefreshToken('valid-refresh');
    configureAuthCallbacks({});
    vi.restoreAllMocks();
  });

  it('triggers only one refresh for three simultaneous 401 responses and retries all three', async () => {
    let refreshCalls = 0;
    const retriedWithNewToken: string[] = [];

    const refreshSpy = vi.spyOn(axios, 'post').mockImplementation(async (url) => {
      expect(url).toBe('/api/auth/refresh');
      refreshCalls += 1;
      await new Promise((resolve) => setTimeout(resolve, 20));
      return {
        data: { accessToken: 'new-access', refreshToken: 'new-refresh' },
        status: 200,
        statusText: 'OK',
        headers: {},
        config: {} as InternalAxiosRequestConfig,
      };
    });

    const adapter: AxiosAdapter = async (config) => {
      const auth = config.headers?.Authorization as string | undefined;
      if (auth === 'Bearer new-access') {
        retriedWithNewToken.push(config.url ?? '');
        return makeResponse(config, 200, { ok: true, url: config.url });
      }
      throw new axios.AxiosError('Unauthorized', '401', config, undefined, makeResponse(config, 401, {}));
    };

    const originalAdapter = httpClient.defaults.adapter;
    httpClient.defaults.adapter = adapter;

    try {
      const results = await Promise.all([
        httpClient.get('/customers'),
        httpClient.get('/products'),
        httpClient.get('/orders'),
      ]);

      expect(results).toHaveLength(3);
      expect(results.every((r) => r.status === 200)).toBe(true);
      expect(refreshCalls).toBe(1);
      expect(retriedWithNewToken).toHaveLength(3);
      expect(window.localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY)).toBe('new-refresh');
    } finally {
      httpClient.defaults.adapter = originalAdapter;
      refreshSpy.mockRestore();
    }
  });

  it('clears session and calls onAuthFailure without looping when refresh fails', async () => {
    const onAuthFailure = vi.fn();
    configureAuthCallbacks({ onAuthFailure });

    const refreshSpy = vi.spyOn(axios, 'post').mockRejectedValue(new Error('Refresh failed'));

    const adapter: AxiosAdapter = async (config) => {
      throw new axios.AxiosError('Unauthorized', '401', config, undefined, makeResponse(config, 401, {}));
    };

    const originalAdapter = httpClient.defaults.adapter;
    httpClient.defaults.adapter = adapter;

    try {
      await expect(httpClient.get('/customers')).rejects.toBeDefined();
      expect(refreshSpy).toHaveBeenCalledTimes(1);
      expect(onAuthFailure).toHaveBeenCalledTimes(1);
      expect(window.localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY)).toBeNull();
    } finally {
      httpClient.defaults.adapter = originalAdapter;
      refreshSpy.mockRestore();
    }
  });
});
