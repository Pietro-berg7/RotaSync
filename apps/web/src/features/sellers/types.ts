import type { UserPermissions } from '../auth/permissions';

export interface SellerDto {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
  permissions: UserPermissions;
  createdAt: string;
  updatedAt: string | null;
}

export interface SellerQuery {
  search?: string;
  onlyActive?: boolean;
  page?: number;
  pageSize?: number;
}

export interface CreateSellerPayload {
  name: string;
  email: string;
  password: string;
}

export interface UpdateSellerPayload {
  name: string;
  email: string;
  isActive: boolean;
  password?: string;
  permissions?: UserPermissions;
}
