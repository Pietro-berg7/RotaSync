import type { UserIdentity } from '../../shared/types/api.types';
import type { PermissionAction, PermissionResource } from './permissions';

export interface LoginRequest {
  email: string;
  password: string;
}

export interface RefreshRequest {
  refreshToken: string;
}

export interface LogoutRequest {
  refreshToken: string;
}

export interface AuthTokenResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: UserIdentity;
}

export interface AuthContextValue {
  user: UserIdentity | null;
  isAuthenticated: boolean;
  isBootstrapping: boolean;
  isAdmin: boolean;
  can: (resource: PermissionResource, action: PermissionAction) => boolean;
  refreshPermissions: () => Promise<UserIdentity | null>;
  login: (credentials: LoginRequest) => Promise<void>;
  logout: () => Promise<void>;
}
