import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Navigate, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PermissionGuard } from '../app/guards';
import { NoAccessPage } from '../features/auth/no-access-page';
import {
  getFirstAllowedPath,
  hasPermission,
  type UserPermissions,
} from '../features/auth/permissions';
import type { UserIdentity } from '../shared/types/api.types';

const mockUseAuth = vi.fn();

vi.mock('../features/auth/auth-store', () => ({
  useAuth: () => mockUseAuth(),
}));

const NONE_PERMISSIONS: UserPermissions = {
  orders: { read: false, create: false, update: false, delete: false },
  products: { read: false, create: false, update: false, delete: false },
  customers: { read: false, create: false, update: false, delete: false },
};

function makeUser(role: string, permissions: UserPermissions): UserIdentity {
  return {
    id: 'user-1',
    name: 'Usuário Teste',
    email: 'user@rotasync.dev',
    role,
    permissions,
  };
}

function setupAuth(user: UserIdentity, overrides: Record<string, unknown> = {}) {
  mockUseAuth.mockReturnValue({
    user,
    isAuthenticated: true,
    isBootstrapping: false,
    isAdmin: user.role === 'Admin',
    can: (resource: keyof UserPermissions, action: keyof UserPermissions['orders']) =>
      hasPermission(user, resource, action),
    refreshPermissions: vi.fn().mockResolvedValue(user),
    logout: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  });
}

function HomeRedirectTest() {
  const { user } = mockUseAuth();
  return <Navigate to={getFirstAllowedPath(user)} replace />;
}

function renderRoutes(initialEntry: string) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/" element={<HomeRedirectTest />} />
        <Route path="/dashboard" element={<div>Dashboard</div>} />
        <Route
          path="/orders"
          element={
            <PermissionGuard resource="orders" action="read">
              <div>Pedidos</div>
            </PermissionGuard>
          }
        />
        <Route
          path="/customers"
          element={
            <PermissionGuard resource="customers" action="read">
              <div>Clientes</div>
            </PermissionGuard>
          }
        />
        <Route
          path="/products"
          element={
            <PermissionGuard resource="products" action="read">
              <div>Produtos</div>
            </PermissionGuard>
          }
        />
        <Route path="/no-access" element={<NoAccessPage />} />
        <Route path="/login" element={<div>Login</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('PermissionGuard and HomeRedirect', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('redirects Admin from / to /dashboard', async () => {
    setupAuth(makeUser('Admin', NONE_PERMISSIONS));

    renderRoutes('/');

    expect(await screen.findByText('Dashboard')).toBeInTheDocument();
  });

  it('redirects Seller from / to first allowed resource when orders.read is revoked', async () => {
    setupAuth(
      makeUser('Seller', {
        ...NONE_PERMISSIONS,
        customers: { read: true, create: false, update: false, delete: false },
      }),
    );

    renderRoutes('/');

    expect(await screen.findByText('Clientes')).toBeInTheDocument();
  });

  it('redirects Seller away from a revoked route to the first allowed path', async () => {
    setupAuth(
      makeUser('Seller', {
        ...NONE_PERMISSIONS,
        products: { read: true, create: false, update: false, delete: false },
      }),
    );

    renderRoutes('/orders');

    expect(await screen.findByText('Produtos')).toBeInTheDocument();
    expect(screen.queryByText('Pedidos')).not.toBeInTheDocument();
  });

  it('lands Seller with no permissions on /no-access without redirect loop', async () => {
    const refreshPermissions = vi.fn().mockResolvedValue(makeUser('Seller', NONE_PERMISSIONS));
    const logout = vi.fn().mockResolvedValue(undefined);
    setupAuth(makeUser('Seller', NONE_PERMISSIONS), { refreshPermissions, logout });

    renderRoutes('/orders');

    expect(
      await screen.findByRole('heading', { name: /sem permissões de acesso/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/peça ao administrador para liberar ao menos uma permissão de consulta/i),
    ).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /atualizar permissões/i }));
    expect(refreshPermissions).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: /sair/i }));
    expect(logout).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('Login')).toBeInTheDocument();
  });
});
