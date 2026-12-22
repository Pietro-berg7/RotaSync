import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SELLER_PERMISSIONS,
  hasPermission,
  type PermissionAction,
  type PermissionResource,
} from '../features/auth/permissions';
import * as customersApi from '../features/customers/customers-api';
import { OrderFormPage } from '../features/orders/order-form-page';
import * as ordersApi from '../features/orders/orders-api';
import type { OrderDto } from '../features/orders/types';
import * as productsApi from '../features/products/products-api';
import { ApiError } from '../shared/api/api-error';

const mockUseAuth = vi.fn();

vi.mock('../features/auth/auth-store', () => ({
  useAuth: () => mockUseAuth(),
}));

function mockSellerAuth(permissions = DEFAULT_SELLER_PERMISSIONS) {
  mockUseAuth.mockReturnValue({
    isAdmin: false,
    can: (resource: PermissionResource, action: PermissionAction) =>
      hasPermission({ role: 'Seller', permissions }, resource, action),
  });
}

function makeOrder(overrides: Partial<OrderDto> = {}): OrderDto {
  return {
    id: 'ord-42',
    number: 42,
    clientRequestId: 'req-42',
    customerId: 'cust-1',
    customerName: 'Mercado Alfa',
    sellerId: 'sel-1',
    sellerName: 'Ana Silva',
    status: 'Pending',
    notes: 'Entregar cedo',
    total: 150,
    createdAtDevice: '2026-12-20T10:00:00Z',
    syncedAt: '2026-12-20T10:05:00Z',
    createdAt: '2026-12-20T10:05:00Z',
    version: 3,
    items: [
      {
        id: 'item-1',
        productId: 'prod-1',
        productSku: 'SKU-001',
        productName: 'Café Especial',
        quantity: 2,
        unitPrice: 50,
        total: 100,
      },
      {
        id: 'item-2',
        productId: 'prod-2',
        productSku: 'SKU-002',
        productName: 'Açúcar Cristal',
        quantity: 1,
        unitPrice: 50,
        total: 50,
      },
    ],
    ...overrides,
  };
}

function mockCatalogs() {
  vi.spyOn(customersApi, 'listCustomers').mockResolvedValue({
    items: [
      {
        id: 'cust-1',
        name: 'Mercado Alfa',
        document: '52998224725',
        email: 'alfa@teste.dev',
        phone: '11999990000',
        city: 'São Paulo',
        state: 'SP',
        createdAt: '2026-12-22T00:00:00Z',
        updatedAt: '2026-12-22T00:00:00Z',
      },
    ],
    page: 1,
    pageSize: 100,
    totalCount: 1,
    totalPages: 1,
  });

  vi.spyOn(productsApi, 'listProducts').mockResolvedValue({
    items: [
      {
        id: 'prod-1',
        sku: 'SKU-001',
        name: 'Café Especial',
        price: 50,
        stockQty: 20,
        isActive: true,
        version: 1,
        createdAt: '2026-12-22T00:00:00Z',
        updatedAt: '2026-12-22T00:00:00Z',
      },
      {
        id: 'prod-2',
        sku: 'SKU-002',
        name: 'Açúcar Cristal',
        price: 25,
        stockQty: 15,
        isActive: true,
        version: 1,
        createdAt: '2026-12-22T00:00:00Z',
        updatedAt: '2026-12-22T00:00:00Z',
      },
    ],
    page: 1,
    pageSize: 100,
    totalCount: 2,
    totalPages: 1,
  });
}

function renderOrderForm(initialPath: string) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const invalidateSpy = vi.spyOn(client, 'invalidateQueries');

  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialPath]}>
        <Routes>
          <Route path="/orders" element={<div>Lista de pedidos</div>} />
          <Route path="/orders/new" element={<OrderFormPage />} />
          <Route path="/orders/:id/edit" element={<OrderFormPage />} />
          <Route path="/orders/:id" element={<div>Detalhes do pedido</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return { client, invalidateSpy };
}

describe('OrderFormPage create and edit flows', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('creates an order, reuses the exact same clientRequestId on retry, and navigates to details', async () => {
    const user = userEvent.setup();
    mockSellerAuth();
    mockCatalogs();

    const createSpy = vi
      .spyOn(ordersApi, 'createOrder')
      .mockRejectedValueOnce(new ApiError({ status: 500, message: 'Falha temporária' }))
      .mockResolvedValueOnce(makeOrder({ id: 'ord-created' }));

    const { invalidateSpy } = renderOrderForm('/orders/new');

    const customerSelect = await screen.findByLabelText(/cliente \*/i);
    await waitFor(() => {
      expect(screen.getByRole('option', { name: /Mercado Alfa/i })).toBeInTheDocument();
    });
    await user.selectOptions(customerSelect, 'cust-1');

    await user.click(await screen.findByRole('button', { name: /adicionar café especial/i }));
    await user.click(screen.getByRole('button', { name: /adicionar açúcar cristal/i }));

    const qtyCafe = screen.getByLabelText(/quantidade de café especial/i);
    fireEvent.change(qtyCafe, { target: { value: '2' } });

    const qtyAcucar = screen.getByLabelText(/quantidade de açúcar cristal/i);
    fireEvent.change(qtyAcucar, { target: { value: '3' } });

    // 2 * 50 + 3 * 25 = 175
    expect(screen.getByTestId('estimated-total')).toHaveTextContent(/175,00/);

    fireEvent.change(screen.getByLabelText(/observações/i), {
      target: { value: 'Entregar no portão' },
    });
    await user.click(screen.getByRole('button', { name: /criar pedido/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/falha temporária/i);
    expect(createSpy).toHaveBeenCalledTimes(1);
    const firstPayload = createSpy.mock.calls[0][0];
    expect(firstPayload.clientRequestId).toBeTruthy();
    expect(firstPayload.items).toEqual([
      { productId: 'prod-1', quantity: 2 },
      { productId: 'prod-2', quantity: 3 },
    ]);
    expect(firstPayload.notes).toBe('Entregar no portão');

    // Retry submit
    await user.click(screen.getByRole('button', { name: /criar pedido/i }));

    expect(await screen.findByText('Detalhes do pedido')).toBeInTheDocument();
    expect(createSpy).toHaveBeenCalledTimes(2);
    const secondPayload = createSpy.mock.calls[1][0];
    expect(secondPayload.clientRequestId).toBe(firstPayload.clientRequestId);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['orders'] });
  });

  it('loads existing Pending order in edit mode, sends version, invalidates, and navigates on success', async () => {
    const user = userEvent.setup();
    mockSellerAuth({
      ...DEFAULT_SELLER_PERMISSIONS,
      orders: { read: true, create: true, update: true, delete: false },
    });
    mockCatalogs();

    vi.spyOn(ordersApi, 'getOrderById').mockResolvedValue(makeOrder({ id: 'ord-42', version: 5 }));
    const updateSpy = vi
      .spyOn(ordersApi, 'updateOrder')
      .mockResolvedValue(makeOrder({ id: 'ord-42', version: 6 }));

    const { invalidateSpy } = renderOrderForm('/orders/ord-42/edit');

    expect(await screen.findByText('Editar pedido #42')).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.getByLabelText(/quantidade de café especial/i)).toHaveValue(2);
    });

    const qtyCafe = screen.getByLabelText(/quantidade de café especial/i);
    fireEvent.change(qtyCafe, { target: { value: '4' } });

    await user.click(screen.getByRole('button', { name: /salvar alterações/i }));

    expect(await screen.findByText('Detalhes do pedido')).toBeInTheDocument();
    expect(updateSpy).toHaveBeenCalledWith('ord-42', {
      customerId: 'cust-1',
      version: 5,
      notes: 'Entregar cedo',
      items: [
        { productId: 'prod-1', quantity: 4 },
        { productId: 'prod-2', quantity: 1 },
      ],
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['orders'] });
  });

  it('blocks editing cleanly when order is not Pending', async () => {
    mockSellerAuth({
      ...DEFAULT_SELLER_PERMISSIONS,
      orders: { read: true, create: true, update: true, delete: false },
    });
    mockCatalogs();

    vi.spyOn(ordersApi, 'getOrderById').mockResolvedValue(
      makeOrder({ id: 'ord-99', number: 99, status: 'Approved' }),
    );

    renderOrderForm('/orders/ord-99/edit');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/edição não permitida/i);
    expect(alert).toHaveTextContent(/apenas pedidos pendentes podem ser editados/i);
    expect(screen.getByRole('link', { name: /ver detalhes do pedido/i })).toHaveAttribute(
      'href',
      '/orders/ord-99',
    );
  });

  it('shows permission message when customers.read or products.read is missing', () => {
    mockSellerAuth({
      orders: { read: true, create: true, update: false, delete: false },
      customers: { read: false, create: false, update: false, delete: false },
      products: { read: true, create: false, update: false, delete: false },
    });

    renderOrderForm('/orders/new');

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/permissão necessária/i);
    expect(alert).toHaveTextContent(/clientes/i);
  });
});
