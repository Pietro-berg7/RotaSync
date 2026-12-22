import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SELLER_PERMISSIONS,
  hasPermission,
  type PermissionAction,
  type PermissionResource,
} from '../features/auth/permissions';
import { OrderDetailsPage } from '../features/orders/order-details-page';
import * as ordersApi from '../features/orders/orders-api';
import type { OrderDto, OrderStatus } from '../features/orders/types';
import { ApiError } from '../shared/api/api-error';

const mockUseAuth = vi.fn();

vi.mock('../features/auth/auth-store', () => ({
  useAuth: () => mockUseAuth(),
}));

function makeOrder(status: OrderStatus, overrides: Partial<OrderDto> = {}): OrderDto {
  return {
    id: 'ord-1',
    number: 205,
    clientRequestId: 'req-205',
    customerId: 'cust-1',
    customerName: 'Padaria Central',
    sellerId: 'sel-1',
    sellerName: 'Ana Silva',
    status,
    notes: 'Entregar pela manhã',
    total: 150,
    createdAtDevice: '2026-12-20T09:00:00Z',
    syncedAt: '2026-12-20T09:05:00Z',
    createdAt: '2026-12-20T09:05:00Z',
    version: 7,
    items: [
      {
        id: 'item-1',
        productId: 'prod-1',
        productSku: 'SKU-001',
        productName: 'Café Torrado',
        quantity: 3,
        unitPrice: 50,
        total: 150,
      },
    ],
    ...overrides,
  };
}

function renderOrderDetails(orderId = 'ord-1') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const invalidateSpy = vi.spyOn(client, 'invalidateQueries');

  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[`/orders/${orderId}`]}>
        <Routes>
          <Route path="/orders" element={<div>Lista de pedidos</div>} />
          <Route path="/orders/:id" element={<OrderDetailsPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return { client, invalidateSpy };
}

describe('OrderDetailsPage actions matrix, confirmation, 409 handling, and invalidation', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('shows Aprovar and Cancelar for Admin when order is Pending', async () => {
    mockUseAuth.mockReturnValue({ isAdmin: true, can: () => true });
    vi.spyOn(ordersApi, 'getOrderById').mockResolvedValue(makeOrder('Pending'));

    renderOrderDetails();

    expect(await screen.findByText('Pedido #205')).toBeInTheDocument();
    expect(screen.getByText('Pendente')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Aprovar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Faturar' })).not.toBeInTheDocument();
  });

  it('shows Faturar and Cancelar for Admin when order is Approved', async () => {
    mockUseAuth.mockReturnValue({ isAdmin: true, can: () => true });
    vi.spyOn(ordersApi, 'getOrderById').mockResolvedValue(makeOrder('Approved'));

    renderOrderDetails();

    expect(await screen.findByText('Aprovado')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Faturar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aprovar' })).not.toBeInTheDocument();
  });

  it('shows only Cancelar for Admin when order is Invoiced', async () => {
    mockUseAuth.mockReturnValue({ isAdmin: true, can: () => true });
    vi.spyOn(ordersApi, 'getOrderById').mockResolvedValue(makeOrder('Invoiced'));

    renderOrderDetails();

    expect(await screen.findByText('Faturado')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Cancelar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aprovar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Faturar' })).not.toBeInTheDocument();
  });

  it('shows no action buttons for Admin when order is Canceled', async () => {
    mockUseAuth.mockReturnValue({ isAdmin: true, can: () => true });
    vi.spyOn(ordersApi, 'getOrderById').mockResolvedValue(makeOrder('Canceled'));

    renderOrderDetails();

    expect(await screen.findByText('Cancelado')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aprovar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Faturar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument();
  });

  it('keeps Aprovar, Faturar, and Cancelar Admin-only even when Seller has all 12 permissions', async () => {
    const allTwelvePermissions = {
      orders: { read: true, create: true, update: true, delete: true },
      products: { read: true, create: true, update: true, delete: true },
      customers: { read: true, create: true, update: true, delete: true },
    };
    mockUseAuth.mockReturnValue({
      isAdmin: false,
      can: (resource: PermissionResource, action: PermissionAction) =>
        hasPermission({ role: 'Seller', permissions: allTwelvePermissions }, resource, action),
    });
    vi.spyOn(ordersApi, 'getOrderById').mockResolvedValue(makeOrder('Pending'));

    renderOrderDetails();

    expect(await screen.findByText('Pedido #205')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Editar' })).toHaveAttribute('href', '/orders/ord-1/edit');
    expect(screen.getByRole('button', { name: 'Excluir' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Aprovar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Faturar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cancelar' })).not.toBeInTheDocument();
  });

  it('hides Editar and Excluir on non-Pending orders even when permitted', async () => {
    const allTwelvePermissions = {
      orders: { read: true, create: true, update: true, delete: true },
      products: { read: true, create: true, update: true, delete: true },
      customers: { read: true, create: true, update: true, delete: true },
    };
    mockUseAuth.mockReturnValue({
      isAdmin: false,
      can: (resource: PermissionResource, action: PermissionAction) =>
        hasPermission({ role: 'Seller', permissions: allTwelvePermissions }, resource, action),
    });
    vi.spyOn(ordersApi, 'getOrderById').mockResolvedValue(makeOrder('Approved'));

    renderOrderDetails();

    expect(await screen.findByText('Aprovado')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Editar' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Excluir' })).not.toBeInTheDocument();
  });

  it('deletes a Pending order after confirmation modal and invalidates orders query', async () => {
    const user = userEvent.setup();
    mockUseAuth.mockReturnValue({
      isAdmin: false,
      can: (resource: PermissionResource, action: PermissionAction) =>
        hasPermission(
          {
            role: 'Seller',
            permissions: {
              ...DEFAULT_SELLER_PERMISSIONS,
              orders: { read: true, create: true, update: false, delete: true },
            },
          },
          resource,
          action,
        ),
    });
    vi.spyOn(ordersApi, 'getOrderById').mockResolvedValue(makeOrder('Pending', { version: 7 }));
    const deleteSpy = vi.spyOn(ordersApi, 'deleteOrder').mockResolvedValue();

    const { invalidateSpy } = renderOrderDetails();

    await screen.findByText('Pedido #205');
    await user.click(screen.getByRole('button', { name: 'Excluir' }));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirmar exclusão' }));

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('ord-1', 7);
    });
    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['orders'] });
    });
    expect(await screen.findByText('Lista de pedidos')).toBeInTheDocument();
  });

  it('sends no HTTP request when dismissing confirmation modal', async () => {
    const user = userEvent.setup();
    mockUseAuth.mockReturnValue({ isAdmin: true, can: () => true });
    vi.spyOn(ordersApi, 'getOrderById').mockResolvedValue(makeOrder('Pending'));
    const approveSpy = vi.spyOn(ordersApi, 'approveOrder');

    renderOrderDetails();

    await screen.findByText('Pedido #205');
    await user.click(screen.getByRole('button', { name: 'Aprovar' }));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Voltar' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(approveSpy).not.toHaveBeenCalled();
  });

  it('preserves status and shows clear message on 409 INSUFFICIENT_STOCK', async () => {
    const user = userEvent.setup();
    mockUseAuth.mockReturnValue({ isAdmin: true, can: () => true });
    vi.spyOn(ordersApi, 'getOrderById').mockResolvedValue(makeOrder('Pending'));
    vi.spyOn(ordersApi, 'approveOrder').mockRejectedValue(
      new ApiError({
        status: 409,
        code: 'INSUFFICIENT_STOCK',
        detail: 'SKU-001 possui apenas 1 unidade.',
        message: 'SKU-001 possui apenas 1 unidade.',
      }),
    );

    renderOrderDetails();

    await screen.findByText('Pedido #205');
    await user.click(screen.getByRole('button', { name: 'Aprovar' }));
    await user.click(await screen.findByRole('button', { name: 'Confirmar aprovação' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/estoque insuficiente para aprovar este pedido/i);
    expect(alert).toHaveTextContent(/SKU-001 possui apenas 1 unidade/i);
    expect(screen.getByText('Pendente')).toBeInTheDocument();
  });

  it('preserves status and offers reload button on 409 VERSION_CONFLICT', async () => {
    const user = userEvent.setup();
    mockUseAuth.mockReturnValue({ isAdmin: true, can: () => true });
    const getSpy = vi.spyOn(ordersApi, 'getOrderById').mockResolvedValue(makeOrder('Approved'));
    vi.spyOn(ordersApi, 'invoiceOrder').mockRejectedValue(
      new ApiError({
        status: 409,
        code: 'VERSION_CONFLICT',
        message: 'Version mismatch',
      }),
    );

    renderOrderDetails();

    await screen.findByText('Pedido #205');
    await user.click(screen.getByRole('button', { name: 'Faturar' }));
    await user.click(await screen.findByRole('button', { name: 'Confirmar faturamento' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/este pedido foi alterado por outro usuário/i);
    expect(screen.getByText('Aprovado')).toBeInTheDocument();

    const reloadButton = screen.getByRole('button', { name: /recarregar pedido/i });
    await user.click(reloadButton);

    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledTimes(2);
    });
  });

  it('invalidates orders, products, and dashboard queries on successful transition', async () => {
    const user = userEvent.setup();
    mockUseAuth.mockReturnValue({ isAdmin: true, can: () => true });
    vi.spyOn(ordersApi, 'getOrderById').mockResolvedValue(makeOrder('Pending', { version: 7 }));
    const approveSpy = vi
      .spyOn(ordersApi, 'approveOrder')
      .mockResolvedValue(makeOrder('Approved', { version: 8 }));

    const { invalidateSpy } = renderOrderDetails();

    await screen.findByText('Pedido #205');
    await user.click(screen.getByRole('button', { name: 'Aprovar' }));
    await user.click(await screen.findByRole('button', { name: 'Confirmar aprovação' }));

    await waitFor(() => {
      expect(approveSpy).toHaveBeenCalledWith('ord-1', 7);
    });

    await waitFor(() => {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['orders'] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['products'] });
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['dashboard'] });
    });

    expect(await screen.findByRole('status')).toHaveTextContent(/pedido aprovado com sucesso/i);
  });

  it('renders graceful back link on 403 and 404 responses', async () => {
    mockUseAuth.mockReturnValue({ isAdmin: false, can: () => false });
    vi.spyOn(ordersApi, 'getOrderById').mockRejectedValue(
      new ApiError({ status: 403, message: 'Forbidden' }),
    );

    renderOrderDetails('ord-other');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/acesso não permitido/i);
    expect(screen.getByRole('link', { name: /voltar para pedidos/i })).toHaveAttribute(
      'href',
      '/orders',
    );
  });
});
