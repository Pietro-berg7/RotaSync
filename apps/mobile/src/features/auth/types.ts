import type { UserPermissions } from './permissions';

export interface UserIdentity {
  id: string;
  name: string;
  email: string;
  role: 'Admin' | 'Seller' | string;
  permissions?: UserPermissions;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: UserIdentity;
}

export interface LoginPayload {
  email: string;
  password: string;
  deviceName?: string;
}

export type LogoutGuardResult =
  | { status: 'logged_out' }
  | { status: 'pending_orders'; pendingCount: number };

export type LoginResult =
  | { status: 'authenticated'; user: UserIdentity }
  | { status: 'account_conflict'; previousOwnerEmail: string | null; pendingCount: number };
