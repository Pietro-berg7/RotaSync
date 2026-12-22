import { httpClient } from '../../shared/api/http-client';
import type { UserIdentity } from '../../shared/types/api.types';
import type {
  AuthTokenResponse,
  LoginRequest,
  LogoutRequest,
  RefreshRequest,
} from './types';

export async function loginRequest(
  payload: LoginRequest,
): Promise<AuthTokenResponse> {
  const { data } = await httpClient.post<AuthTokenResponse>(
    '/auth/login',
    payload,
  );
  return data;
}

export async function refreshRequest(
  payload: RefreshRequest,
): Promise<AuthTokenResponse> {
  const { data } = await httpClient.post<AuthTokenResponse>(
    '/auth/refresh',
    payload,
  );
  return data;
}

export async function logoutRequest(payload: LogoutRequest): Promise<void> {
  await httpClient.post('/auth/logout', payload);
}

export async function meRequest(): Promise<UserIdentity> {
  const { data } = await httpClient.get<UserIdentity>('/auth/me');
  return data;
}
