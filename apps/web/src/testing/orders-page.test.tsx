import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as ordersApi from '../features/orders/orders-api';
import { OrdersPage } from '../features/orders/orders-page';
import type { OrderDto } from '../features/orders/types';
import * as sellersApi from '../features/sellers/sellers-api';
import {
  DEFAULT_SELLER_PERMISSIONS,
  hasPermission,
  type PermissionAction,
  type PermissionResource,
} from '../features/auth/permissions';
import type { SellerDto } from '../features/sellers/types';

const mockUseAuth = vi.fn();

vi.mock('../features/auth/auth-store', () => ({
  useAuth: () => mockUseAuth(),
}));

function makeOrder(overrides: Partial<OrderDto> = {}): OrderDto {
  return {
    id: 'ord-1',
    number: 101,
    clientRequestId: 'req-1',
    customerId: 'cust-1',
    customerName: 'Mercado Alfa',
    sellerId: 'sel-1',
    sellerName: 'Ana Silva',
    status: 'Pending',
    notes: null,
    total: 250.5,
    createdAtDevice: '2026-12-20T10:00:00Z',
    syncedAt: '2026-12-20T10:05:00Z',
    createdAt: '2026-12-20T10:05:00Z',
    version: 1,
    items: [],
    ...overrides,
  };
}

function makeSeller(overrides: Partial<SellerDto> = {}): SellerDto {
  return {
    id: 'sel-1',
    name: 'Ana Silva',
    email: 'ana@rotasync.dev',
    isActive: true,
    permissions: {
      orders: { ...DEFAULT_SELLER_PERMISSIONS.orders },
      products: { ...DEFAULT_SELLER_PERMISSIONS.products },
      customers: { ...DEFAULT_SELLER_PERMISSIONS.customers },
    },
    createdAt: '2026-12-20T10:00:00Z',
    updatedAt: null,
    ...overrides,
  };
}

function renderOrdersPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <OrdersPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('OrdersPage filters, pagination, and role gating', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('hides seller filter for Seller, shows Novo pedido when permitted, and does not fetch seller options', async () => {
    mockUseAuth.mockReturnValue({
      isAdmin: false,
      can: (resource: PermissionResource, action: PermissionAction) =>
        hasPermission(
          { role: 'Seller', permissions: DEFAULT_SELLER_PERMISSIONS },
          resource,
          action,
        ),
    });
    const listSpy = vi.spyOn(ordersApi, 'listOrders').mockResolvedValue({
      items: [makeOrder()],
      page: 1,
      pageSize: 10,
      totalCount: 1,
      totalPages: 1,
    });
    const listSellersSpy = vi.spyOn(sellersApi, 'listSellers');

    renderOrdersPage();

    expect(await screen.findByText('#101')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /novo pedido/i })).toHaveAttribute(
      'href',
      '/orders/new',
    );
    expect(screen.queryByLabelText(/vendedor/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /ver detalhes do pedido #101/i })).toHaveAttribute(
      'href',
      '/orders/ord-1',
    );
    expect(listSpy).toHaveBeenCalledTimes(1);
    expect(listSpy).toHaveBeenCalledWith({
      status: undefined,
      from: undefined,
      to: undefined,
      sellerId: undefined,
      page: 1,
      pageSize: 10,
    });
    expect(listSellersSpy).not.toHaveBeenCalled();
  });

  it('hides Novo pedido when Seller lacks orders.create permission', async () => {
    mockUseAuth.mockReturnValue({
      isAdmin: false,
      can: (resource: PermissionResource, action: PermissionAction) =>
        hasPermission(
          {
            role: 'Seller',
            permissions: {
              ...DEFAULT_SELLER_PERMISSIONS,
              orders: { read: true, create: false, update: false, delete: false },
            },
          },
          resource,
          action,
        ),
    });
    vi.spyOn(ordersApi, 'listOrders').mockResolvedValue({
      items: [makeOrder()],
      page: 1,
      pageSize: 10,
      totalCount: 1,
      totalPages: 1,
    });

    renderOrdersPage();

    expect(await screen.findByText('#101')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /novo pedido/i })).not.toBeInTheDocument();
  });

  it('shows seller filter for Admin populated from listSellers pageSize 100', async () => {
    mockUseAuth.mockReturnValue({ isAdmin: true, can: () => true });
    vi.spyOn(ordersApi, 'listOrders').mockResolvedValue({
      items: [makeOrder()],
      page: 1,
      pageSize: 10,
      totalCount: 1,
      totalPages: 1,
    });
    const listSellersSpy = vi.spyOn(sellersApi, 'listSellers').mockResolvedValue({
      items: [
        makeSeller({ id: 'sel-2', name: 'Carlos Souza', email: 'carlos@rotasync.dev' }),
        makeSeller({ id: 'sel-1', name: 'Ana Silva', email: 'ana@rotasync.dev' }),
      ],
      page: 1,
      pageSize: 100,
      totalCount: 2,
      totalPages: 1,
    });

    renderOrdersPage();

    const sellerSelect = await screen.findByLabelText(/vendedor/i);
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Ana Silva' })).toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Carlos Souza' })).toBeInTheDocument();
    });

    expect(sellerSelect).toBeInTheDocument();
    expect(listSellersSpy).toHaveBeenCalledWith({ page: 1, pageSize: 100 });
  });

  it('passes filters and pagination params and resets page to 1 when filters change', async () => {
    const user = userEvent.setup();
    mockUseAuth.mockReturnValue({ isAdmin: true, can: () => true });

    const listSpy = vi.spyOn(ordersApi, 'listOrders').mockImplementation(async (params) => ({
      items: [makeOrder()],
      page: params?.page ?? 1,
      pageSize: params?.pageSize ?? 10,
      totalCount: 25,
      totalPages: 3,
    }));
    vi.spyOn(sellersApi, 'listSellers').mockResolvedValue({
      items: [
        makeSeller({ id: 'sel-1', name: 'Ana Silva', email: 'ana@rotasync.dev' }),
        makeSeller({ id: 'sel-2', name: 'Bruno Lima', email: 'bruno@rotasync.dev' }),
      ],
      page: 1,
      pageSize: 100,
      totalCount: 2,
      totalPages: 1,
    });

    renderOrdersPage();

    await screen.findByText('#101');
    await waitFor(() => {
      expect(screen.getByRole('option', { name: 'Bruno Lima' })).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: /próxima/i }));

    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledWith({
        status: undefined,
        from: undefined,
        to: undefined,
        sellerId: undefined,
        page: 2,
        pageSize: 10,
      });
    });

    await user.selectOptions(screen.getByLabelText(/status/i), 'Approved');

    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledWith({
        status: 'Approved',
        from: undefined,
        to: undefined,
        sellerId: undefined,
        page: 1,
        pageSize: 10,
      });
    });

    fireEvent.change(screen.getByLabelText(/data inicial/i), {
      target: { value: '2026-12-01' },
    });
    fireEvent.change(screen.getByLabelText(/data final/i), {
      target: { value: '2026-12-22' },
    });
    await user.selectOptions(screen.getByLabelText(/vendedor/i), 'sel-2');

    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledWith({
        status: 'Approved',
        from: '2026-12-01',
        to: '2026-12-22',
        sellerId: 'sel-2',
        page: 1,
        pageSize: 10,
      });
    });
  });
});
