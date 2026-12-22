import { httpClient } from '@/core/api/http-client';

import type { AuthResponse, LoginPayload, UserIdentity } from './types';

export async function loginRequest(payload: LoginPayload): Promise<AuthResponse> {
  const response = await httpClient.post<AuthResponse>('/auth/login', payload);
  return response.data;
}

export async function refreshRequest(
  refreshToken: string,
  deviceName?: string
): Promise<AuthResponse> {
  const body = deviceName ? { refreshToken, deviceName } : { refreshToken };
  const response = await httpClient.post<AuthResponse>('/auth/refresh', body);
  return response.data;
}

export async function logoutRequest(refreshToken: string): Promise<void> {
  await httpClient.post('/auth/logout', { refreshToken });
}

export async function getMeRequest(): Promise<UserIdentity> {
  const response = await httpClient.get<UserIdentity>('/auth/me');
  return response.data;
}
