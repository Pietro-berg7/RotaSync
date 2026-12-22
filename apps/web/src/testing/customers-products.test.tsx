import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  hasPermission,
  type PermissionAction,
  type PermissionResource,
} from '../features/auth/permissions';
import { CustomersPage } from '../features/customers/customers-page';
import { ProductModal } from '../features/products/product-modal';
import { ProductsPage } from '../features/products/products-page';
import * as customersApi from '../features/customers/customers-api';
import * as productsApi from '../features/products/products-api';

const mockUseAuth = vi.fn();

vi.mock('../features/auth/auth-store', () => ({
  useAuth: () => mockUseAuth(),
}));

function renderWithQuery(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
}

describe('CustomersPage and ProductsPage role gating and states', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('hides write controls for Seller without write permissions on CustomersPage', async () => {
    mockUseAuth.mockReturnValue({ isAdmin: false, can: () => false });
    vi.spyOn(customersApi, 'listCustomers').mockResolvedValue({
      items: [
        {
          id: 'c1',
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
      pageSize: 10,
      totalCount: 1,
      totalPages: 1,
    });

    renderWithQuery(<CustomersPage />);

    expect(await screen.findByText('Mercado Alfa')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /novo cliente/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /excluir/i })).not.toBeInTheDocument();
  });

  it('shows granular write controls for Seller on CustomersPage', async () => {
    mockUseAuth.mockReturnValue({
      isAdmin: false,
      can: (resource: PermissionResource, action: PermissionAction) =>
        hasPermission(
          {
            role: 'Seller',
            permissions: {
              orders: { read: false, create: false, update: false, delete: false },
              products: { read: false, create: false, update: false, delete: false },
              customers: { read: true, create: true, update: true, delete: false },
            },
          },
          resource,
          action,
        ),
    });
    vi.spyOn(customersApi, 'listCustomers').mockResolvedValue({
      items: [
        {
          id: 'c1',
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
      pageSize: 10,
      totalCount: 1,
      totalPages: 1,
    });

    renderWithQuery(<CustomersPage />);

    expect(await screen.findByText('Mercado Alfa')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /novo cliente/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /editar mercado alfa/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /excluir/i })).not.toBeInTheDocument();
  });

  it('shows empty state on CustomersPage when no results match', async () => {
    mockUseAuth.mockReturnValue({ isAdmin: true, can: () => true });
    vi.spyOn(customersApi, 'listCustomers').mockResolvedValue({
      items: [],
      page: 1,
      pageSize: 10,
      totalCount: 0,
      totalPages: 0,
    });

    renderWithQuery(<CustomersPage />);

    expect(await screen.findByText(/nenhum cliente cadastrado/i)).toBeInTheDocument();
  });

  it('hides write and stock adjustment controls for Seller without write permissions on ProductsPage', async () => {
    mockUseAuth.mockReturnValue({ isAdmin: false, can: () => false });
    vi.spyOn(productsApi, 'listProducts').mockResolvedValue({
      items: [
        {
          id: 'p1',
          sku: 'ROT-001',
          name: 'Produto Teste',
          price: 49.9,
          stockQty: 10,
          isActive: true,
          version: 1,
          createdAt: '2026-12-22T00:00:00Z',
          updatedAt: '2026-12-22T00:00:00Z',
        },
      ],
      page: 1,
      pageSize: 10,
      totalCount: 1,
      totalPages: 1,
    });

    renderWithQuery(<ProductsPage />);

    expect(await screen.findByText('Produto Teste')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /novo produto/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /ajustar/i })).not.toBeInTheDocument();
  });

  it('shows granular CRUD controls for Seller on ProductsPage while keeping Ajustar estoque Admin-only', async () => {
    mockUseAuth.mockReturnValue({
      isAdmin: false,
      can: (resource: PermissionResource, action: PermissionAction) =>
        hasPermission(
          {
            role: 'Seller',
            permissions: {
              orders: { read: false, create: false, update: false, delete: false },
              products: { read: true, create: true, update: true, delete: true },
              customers: { read: false, create: false, update: false, delete: false },
            },
          },
          resource,
          action,
        ),
    });
    vi.spyOn(productsApi, 'listProducts').mockResolvedValue({
      items: [
        {
          id: 'p1',
          sku: 'ROT-001',
          name: 'Produto Teste',
          price: 49.9,
          stockQty: 10,
          isActive: true,
          version: 1,
          createdAt: '2026-12-22T00:00:00Z',
          updatedAt: '2026-12-22T00:00:00Z',
        },
      ],
      page: 1,
      pageSize: 10,
      totalCount: 1,
      totalPages: 1,
    });

    renderWithQuery(<ProductsPage />);

    expect(await screen.findByText('Produto Teste')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /novo produto/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /editar produto teste/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /excluir produto teste/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /ajustar/i })).not.toBeInTheDocument();
  });

  it('hides initial stock input and forces stockQty = 0 in ProductModal for Seller', async () => {
    const user = userEvent.setup();
    mockUseAuth.mockReturnValue({ isAdmin: false, can: () => true });
    const createSpy = vi.spyOn(productsApi, 'createProduct').mockResolvedValue({
      id: 'p-new',
      sku: 'SKU-NEW',
      name: 'Produto Vendedor',
      price: 25.5,
      stockQty: 0,
      isActive: true,
      version: 1,
      createdAt: '2026-12-22T00:00:00Z',
      updatedAt: '2026-12-22T00:00:00Z',
    });

    render(
      <ProductModal
        isOpen
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
    );

    expect(screen.queryByLabelText(/estoque inicial/i)).not.toBeInTheDocument();
    await user.type(screen.getByLabelText(/sku \*/i), 'SKU-NEW');
    await user.type(screen.getByLabelText(/nome \*/i), 'Produto Vendedor');
    await user.clear(screen.getByLabelText(/preço/i));
    await user.type(screen.getByLabelText(/preço/i), '25.5');
    await user.click(screen.getByRole('button', { name: /cadastrar produto/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        sku: 'SKU-NEW',
        name: 'Produto Vendedor',
        price: 25.5,
        stockQty: 0,
        isActive: true,
      });
    });
  });

  it('allows Admin to open stock adjustment modal and requires a reason', async () => {
    const user = userEvent.setup();
    mockUseAuth.mockReturnValue({ isAdmin: true, can: () => true });
    vi.spyOn(productsApi, 'listProducts').mockResolvedValue({
      items: [
        {
          id: 'p1',
          sku: 'ROT-001',
          name: 'Produto Admin',
          price: 20,
          stockQty: 5,
          isActive: true,
          version: 3,
          createdAt: '2026-12-22T00:00:00Z',
          updatedAt: '2026-12-22T00:00:00Z',
        },
      ],
      page: 1,
      pageSize: 10,
      totalCount: 1,
      totalPages: 1,
    });
    const adjustSpy = vi.spyOn(productsApi, 'adjustProductStock');

    renderWithQuery(<ProductsPage />);

    await screen.findByText('Produto Admin');
    const adjustBtn = screen.getByRole('button', { name: /ajustar/i });
    await user.click(adjustBtn);

    const submitBtn = await screen.findByRole('button', { name: /aplicar ajuste/i });
    await user.click(submitBtn);

    await waitFor(() => {
      expect(adjustSpy).not.toHaveBeenCalled();
    });
  });
});
