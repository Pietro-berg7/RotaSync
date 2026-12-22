import type { UserIdentity } from '../../shared/types/api.types';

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

export const PERMISSION_RESOURCES: readonly PermissionResource[] = [
  'orders',
  'products',
  'customers',
] as const;

export const PERMISSION_ACTIONS: readonly PermissionAction[] = [
  'read',
  'create',
  'update',
  'delete',
] as const;

export const DEFAULT_SELLER_PERMISSIONS: UserPermissions = {
  orders: { read: true, create: true, update: false, delete: false },
  products: { read: true, create: false, update: false, delete: false },
  customers: { read: true, create: false, update: false, delete: false },
};

const RESOURCE_LABELS: Record<PermissionResource, string> = {
  orders: 'Pedidos',
  products: 'Produtos',
  customers: 'Clientes',
};

export function clonePermissions(permissions: UserPermissions): UserPermissions {
  return {
    orders: { ...permissions.orders },
    products: { ...permissions.products },
    customers: { ...permissions.customers },
  };
}

export function hasPermission(
  user: Pick<UserIdentity, 'role' | 'permissions'> | null | undefined,
  resource: PermissionResource,
  action: PermissionAction,
): boolean {
  if (!user) {
    return false;
  }
  if (user.role === 'Admin') {
    return true;
  }
  return Boolean(user.permissions?.[resource]?.[action]);
}

export function getFirstAllowedPath(
  user: Pick<UserIdentity, 'role' | 'permissions'> | null | undefined,
): string {
  if (!user) {
    return '/no-access';
  }
  if (user.role === 'Admin') {
    return '/dashboard';
  }
  if (hasPermission(user, 'orders', 'read')) {
    return '/orders';
  }
  if (hasPermission(user, 'customers', 'read')) {
    return '/customers';
  }
  if (hasPermission(user, 'products', 'read')) {
    return '/products';
  }
  return '/no-access';
}

export function validatePermissionDependencies(matrix: UserPermissions): string[] {
  const errors: string[] = [];

  for (const resource of PERMISSION_RESOURCES) {
    const group = matrix[resource];
    const hasWrite = group.create || group.update || group.delete;
    if (hasWrite && !group.read) {
      errors.push(
        `Em ${RESOURCE_LABELS[resource]}, criar, editar ou excluir exige a permissão Consultar.`,
      );
    }
  }

  if (matrix.orders.create || matrix.orders.update) {
    const missingReads: string[] = [];
    if (!matrix.customers.read) {
      missingReads.push('Clientes');
    }
    if (!matrix.products.read) {
      missingReads.push('Produtos');
    }
    if (missingReads.length > 0) {
      errors.push(
        `Criar ou editar pedidos exige Consultar em ${missingReads.join(' e ')}.`,
      );
    }
  }

  return errors;
}
