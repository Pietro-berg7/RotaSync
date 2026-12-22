import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminGuard } from '../app/guards';
import { DEFAULT_SELLER_PERMISSIONS } from '../features/auth/permissions';
import * as sellersApi from '../features/sellers/sellers-api';
import { SellersPage } from '../features/sellers/sellers-page';
import type { SellerDto } from '../features/sellers/types';
import { ApiError } from '../shared/api/api-error';

const mockUseAuth = vi.fn();

vi.mock('../features/auth/auth-store', () => ({
  useAuth: () => mockUseAuth(),
}));

function makeSeller(overrides: Partial<SellerDto> = {}): SellerDto {
  return {
    id: 'sel-1',
    name: 'Vendedor RotaSync',
    email: 'seller@rotasync.dev',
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

function renderSellersPage() {
  return render(
    <MemoryRouter initialEntries={['/sellers']}>
      <Routes>
        <Route
          path="/sellers"
          element={
            <AdminGuard>
              <SellersPage />
            </AdminGuard>
          }
        />
        <Route path="/orders" element={<div>Página de pedidos</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe('SellersPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockUseAuth.mockReturnValue({ isAdmin: true, isBootstrapping: false });
  });

  it('redirects Seller away from /sellers via AdminGuard', async () => {
    mockUseAuth.mockReturnValue({ isAdmin: false, isBootstrapping: false });
    const listSpy = vi.spyOn(sellersApi, 'listSellers');

    renderSellersPage();

    expect(await screen.findByText('Página de pedidos')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /vendedores/i })).not.toBeInTheDocument();
    expect(listSpy).not.toHaveBeenCalled();
  });

  it('renders listed sellers with active and inactive badges', async () => {
    vi.spyOn(sellersApi, 'listSellers').mockResolvedValue({
      items: [
        makeSeller({ id: 'sel-1', name: 'Ana Silva', email: 'ana@rotasync.dev', isActive: true }),
        makeSeller({
          id: 'sel-2',
          name: 'Bruno Costa',
          email: 'bruno@rotasync.dev',
          isActive: false,
        }),
      ],
      page: 1,
      pageSize: 10,
      totalCount: 2,
      totalPages: 1,
    });

    renderSellersPage();

    expect(await screen.findByText('Ana Silva')).toBeInTheDocument();
    expect(screen.getByText('ana@rotasync.dev')).toBeInTheDocument();
    expect(screen.getByText('Ativo')).toBeInTheDocument();
    expect(screen.getByText('Bruno Costa')).toBeInTheDocument();
    expect(screen.getByText('Inativo')).toBeInTheDocument();
  });

  it('shows empty state when no sellers are returned', async () => {
    vi.spyOn(sellersApi, 'listSellers').mockResolvedValue({
      items: [],
      page: 1,
      pageSize: 10,
      totalCount: 0,
      totalPages: 1,
    });

    renderSellersPage();

    expect(
      await screen.findByText('Nenhum vendedor cadastrado até o momento.'),
    ).toBeInTheDocument();
  });

  it('creates a new seller and refreshes the list', async () => {
    const user = userEvent.setup();
    const listSpy = vi.spyOn(sellersApi, 'listSellers').mockResolvedValue({
      items: [],
      page: 1,
      pageSize: 10,
      totalCount: 0,
      totalPages: 1,
    });
    const createSpy = vi
      .spyOn(sellersApi, 'createSeller')
      .mockResolvedValue(
        makeSeller({ id: 'sel-new', name: 'Carlos Lima', email: 'carlos@rotasync.dev' }),
      );

    renderSellersPage();

    await screen.findByText('Nenhum vendedor cadastrado até o momento.');
    await user.click(screen.getByRole('button', { name: /novo vendedor/i }));

    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/nome/i), 'Carlos Lima');
    await user.type(within(dialog).getByLabelText(/e-mail/i), 'Carlos@RotaSync.dev');
    await user.type(within(dialog).getByLabelText(/senha/i), 'Secret123');
    await user.click(within(dialog).getByRole('button', { name: /cadastrar vendedor/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        name: 'Carlos Lima',
        email: 'carlos@rotasync.dev',
        password: 'Secret123',
      });
    });

    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledTimes(2);
    });
  });

  it('shows inline 409 error when email is already registered', async () => {
    const user = userEvent.setup();
    vi.spyOn(sellersApi, 'listSellers').mockResolvedValue({
      items: [],
      page: 1,
      pageSize: 10,
      totalCount: 0,
      totalPages: 1,
    });
    vi.spyOn(sellersApi, 'createSeller').mockRejectedValue(
      new ApiError({
        status: 409,
        message: 'Conflito',
        detail: 'Já existe um usuário com este e-mail.',
      }),
    );

    renderSellersPage();

    await screen.findByText('Nenhum vendedor cadastrado até o momento.');
    await user.click(screen.getByRole('button', { name: /novo vendedor/i }));

    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/nome/i), 'Duplicado');
    await user.type(within(dialog).getByLabelText(/e-mail/i), 'seller@rotasync.dev');
    await user.type(within(dialog).getByLabelText(/senha/i), 'Seller@123');
    await user.click(within(dialog).getByRole('button', { name: /cadastrar vendedor/i }));

    expect(
      await within(dialog).findByText('Já existe um usuário com este e-mail.'),
    ).toBeInTheDocument();
  });

  it('edits a seller without changing password when field is blank', async () => {
    const user = userEvent.setup();
    const seller = makeSeller();
    vi.spyOn(sellersApi, 'listSellers').mockResolvedValue({
      items: [seller],
      page: 1,
      pageSize: 10,
      totalCount: 1,
      totalPages: 1,
    });
    const updateSpy = vi
      .spyOn(sellersApi, 'updateSeller')
      .mockResolvedValue({ ...seller, name: 'Vendedor Atualizado', isActive: false });

    renderSellersPage();

    await screen.findByText('Vendedor RotaSync');
    await user.click(screen.getByRole('button', { name: /editar vendedor rotasync/i }));

    const dialog = await screen.findByRole('dialog');
    const nameInput = within(dialog).getByLabelText(/nome/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Vendedor Atualizado');
    await user.click(within(dialog).getByLabelText(/ativo/i));
    await user.click(within(dialog).getByRole('button', { name: /salvar alterações/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('sel-1', {
        name: 'Vendedor Atualizado',
        email: 'seller@rotasync.dev',
        isActive: false,
        permissions: DEFAULT_SELLER_PERMISSIONS,
      });
    });
  });

  it('opens confirmation modal and deletes seller', async () => {
    const user = userEvent.setup();
    const seller = makeSeller();
    const listSpy = vi.spyOn(sellersApi, 'listSellers').mockResolvedValue({
      items: [seller],
      page: 1,
      pageSize: 10,
      totalCount: 1,
      totalPages: 1,
    });
    const deleteSpy = vi.spyOn(sellersApi, 'deleteSeller').mockResolvedValue();

    renderSellersPage();

    await screen.findByText('Vendedor RotaSync');
    await user.click(screen.getByRole('button', { name: /excluir vendedor rotasync/i }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/tem certeza que deseja excluir/i)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /confirmar exclusão/i }));

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('sel-1');
    });
    await waitFor(() => {
      expect(listSpy).toHaveBeenCalledTimes(2);
    });
  });
});
