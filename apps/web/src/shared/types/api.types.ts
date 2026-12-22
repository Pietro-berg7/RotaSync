import type { UserPermissions } from '../../features/auth/permissions';

export interface PagedResult<T> {
  items: T[];
  page: number;
  pageSize: number;
  totalCount: number;
  totalPages: number;
}

export interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
  instance?: string;
  code?: string;
  errors?: Record<string, string[]>;
}

export interface UserIdentity {
  id: string;
  name: string;
  email: string;
  role: string;
  permissions: UserPermissions;
}
