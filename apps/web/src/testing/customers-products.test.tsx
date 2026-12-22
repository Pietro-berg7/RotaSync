import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CustomersPage } from '../features/customers/customers-page';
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

  it('hides write controls for Seller on CustomersPage', async () => {
    mockUseAuth.mockReturnValue({ isAdmin: false });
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

  it('shows empty state on CustomersPage when no results match', async () => {
    mockUseAuth.mockReturnValue({ isAdmin: true });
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

  it('hides write and stock adjustment controls for Seller on ProductsPage', async () => {
    mockUseAuth.mockReturnValue({ isAdmin: false });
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

  it('allows Admin to open stock adjustment modal and requires a reason', async () => {
    const user = userEvent.setup();
    mockUseAuth.mockReturnValue({ isAdmin: true });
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
