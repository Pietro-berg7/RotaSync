import type { UserIdentity } from './types';

export interface ResourcePermissions {
  read: boolean;
  create: boolean;
  update: boolean;
  delete: boolean;
}

export interface UserPermissions {
  orders: ResourcePermissions;
  products: ResourcePermissions;
  customers: ResourcePermissions;
}

export type PermissionResource = 'orders' | 'products' | 'customers';
export type PermissionAction = 'read' | 'create' | 'update' | 'delete';

export const DEFAULT_SELLER_PERMISSIONS: UserPermissions = {
  orders: { read: true, create: true, update: false, delete: false },
  products: { read: true, create: false, update: false, delete: false },
  customers: { read: true, create: false, update: false, delete: false },
};

export const FULL_PERMISSIONS: UserPermissions = {
  orders: { read: true, create: true, update: true, delete: true },
  products: { read: true, create: true, update: true, delete: true },
  customers: { read: true, create: true, update: true, delete: true },
};

export function hasPermission(
  user: Pick<UserIdentity, 'role' | 'permissions'> | null | undefined,
  resource: PermissionResource,
  action: PermissionAction
): boolean {
  if (!user) {
    return false;
  }

  if (user.role === 'Admin') {
    return true;
  }

  const permissions = user.permissions ?? DEFAULT_SELLER_PERMISSIONS;
  return Boolean(permissions[resource]?.[action]);
}
