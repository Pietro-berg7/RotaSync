import type { UserIdentity } from '../../shared/types/api.types';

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
  login: (credentials: LoginRequest) => Promise<void>;
  logout: () => Promise<void>;
}
