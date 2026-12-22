import * as SecureStore from 'expo-secure-store';

import type { UserIdentity } from '@/features/auth/types';

export const SECURE_STORAGE_KEYS = {
  accessToken: 'rotasync.access_token',
  refreshToken: 'rotasync.refresh_token',
  user: 'rotasync.user',
} as const;

export interface ISecureTokenStorage {
  getAccessToken(): Promise<string | null>;
  getRefreshToken(): Promise<string | null>;
  getUser(): Promise<UserIdentity | null>;
  saveSession(accessToken: string, refreshToken: string, user: UserIdentity): Promise<void>;
  saveUser(user: UserIdentity): Promise<void>;
  updateTokens(accessToken: string, refreshToken: string): Promise<void>;
  clear(): Promise<void>;
}

export function createExpoSecureStorage(): ISecureTokenStorage {
  return {
    getAccessToken(): Promise<string | null> {
      return SecureStore.getItemAsync(SECURE_STORAGE_KEYS.accessToken);
    },

    getRefreshToken(): Promise<string | null> {
      return SecureStore.getItemAsync(SECURE_STORAGE_KEYS.refreshToken);
    },

    async getUser(): Promise<UserIdentity | null> {
      const raw = await SecureStore.getItemAsync(SECURE_STORAGE_KEYS.user);
      if (!raw) {
        return null;
      }

      try {
        const parsed = JSON.parse(raw) as unknown;
        if (
          typeof parsed === 'object' &&
          parsed !== null &&
          typeof (parsed as UserIdentity).id === 'string' &&
          typeof (parsed as UserIdentity).email === 'string'
        ) {
          return parsed as UserIdentity;
        }
        return null;
      } catch {
        return null;
      }
    },

    async saveSession(
      accessToken: string,
      refreshToken: string,
      user: UserIdentity
    ): Promise<void> {
      await Promise.all([
        SecureStore.setItemAsync(SECURE_STORAGE_KEYS.accessToken, accessToken),
        SecureStore.setItemAsync(SECURE_STORAGE_KEYS.refreshToken, refreshToken),
        SecureStore.setItemAsync(SECURE_STORAGE_KEYS.user, JSON.stringify(user)),
      ]);
    },

    async updateTokens(accessToken: string, refreshToken: string): Promise<void> {
      await Promise.all([
        SecureStore.setItemAsync(SECURE_STORAGE_KEYS.accessToken, accessToken),
        SecureStore.setItemAsync(SECURE_STORAGE_KEYS.refreshToken, refreshToken),
      ]);
    },

    async saveUser(user: UserIdentity): Promise<void> {
      await SecureStore.setItemAsync(SECURE_STORAGE_KEYS.user, JSON.stringify(user));
    },

    async clear(): Promise<void> {
      await Promise.all([
        SecureStore.deleteItemAsync(SECURE_STORAGE_KEYS.accessToken),
        SecureStore.deleteItemAsync(SECURE_STORAGE_KEYS.refreshToken),
        SecureStore.deleteItemAsync(SECURE_STORAGE_KEYS.user),
      ]);
    },
  };
}
