import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SELLER_PERMISSIONS,
  type UserPermissions,
} from '../features/auth/permissions';
import { SellerModal } from '../features/sellers/seller-modal';
import * as sellersApi from '../features/sellers/sellers-api';
import type { SellerDto } from '../features/sellers/types';

function makeSeller(permissions: UserPermissions = DEFAULT_SELLER_PERMISSIONS): SellerDto {
  return {
    id: 'sel-1',
    name: 'Ana Silva',
    email: 'ana@rotasync.dev',
    isActive: true,
    permissions: {
      orders: { ...permissions.orders },
      products: { ...permissions.products },
      customers: { ...permissions.customers },
    },
    createdAt: '2026-12-20T10:00:00Z',
    updatedAt: null,
  };
}

describe('SellerModal permissions matrix', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders 12 labeled checkboxes matching the seller permissions', () => {
    const seller = makeSeller();
    render(
      <SellerModal
        isOpen
        onClose={vi.fn()}
        onSaved={vi.fn()}
        seller={seller}
      />,
    );

    const dialog = screen.getByRole('dialog');
    const table = within(dialog).getByRole('table');
    const checkboxes = within(table).getAllByRole('checkbox');

    expect(checkboxes).toHaveLength(12);
    expect(within(table).getByRole('checkbox', { name: 'Consultar Pedidos' })).toBeChecked();
    expect(within(table).getByRole('checkbox', { name: 'Criar Pedidos' })).toBeChecked();
    expect(within(table).getByRole('checkbox', { name: 'Editar Pedidos' })).not.toBeChecked();
    expect(within(table).getByRole('checkbox', { name: 'Excluir Pedidos' })).not.toBeChecked();
    expect(within(table).getByRole('checkbox', { name: 'Consultar Produtos' })).toBeChecked();
    expect(within(table).getByRole('checkbox', { name: 'Criar Produtos' })).not.toBeChecked();
    expect(within(table).getByRole('checkbox', { name: 'Editar Produtos' })).not.toBeChecked();
    expect(within(table).getByRole('checkbox', { name: 'Excluir Produtos' })).not.toBeChecked();
    expect(within(table).getByRole('checkbox', { name: 'Consultar Clientes' })).toBeChecked();
    expect(within(table).getByRole('checkbox', { name: 'Criar Clientes' })).not.toBeChecked();
    expect(within(table).getByRole('checkbox', { name: 'Editar Clientes' })).not.toBeChecked();
    expect(within(table).getByRole('checkbox', { name: 'Excluir Clientes' })).not.toBeChecked();
  });

  it('shows dependency validation errors and blocks submit when rules are violated', async () => {
    const user = userEvent.setup();
    const updateSpy = vi.spyOn(sellersApi, 'updateSeller');

    render(
      <SellerModal
        isOpen
        onClose={vi.fn()}
        onSaved={vi.fn()}
        seller={makeSeller()}
      />,
    );

    const dialog = screen.getByRole('dialog');
    const saveButton = within(dialog).getByRole('button', { name: /salvar alterações/i });

    // Unchecking Consultar Clientes while Criar Pedidos is checked violates dependency
    await user.click(within(dialog).getByRole('checkbox', { name: 'Consultar Clientes' }));

    expect(
      await within(dialog).findByText(
        /Criar ou editar pedidos exige Consultar em Clientes\./i,
      ),
    ).toBeInTheDocument();
    expect(saveButton).toBeDisabled();

    // Unchecking Consultar Pedidos while Criar Pedidos is checked violates same-resource rule
    await user.click(within(dialog).getByRole('checkbox', { name: 'Consultar Pedidos' }));
    expect(
      within(dialog).getByText(
        /Em Pedidos, criar, editar ou excluir exige a permissão Consultar\./i,
      ),
    ).toBeInTheDocument();

    expect(updateSpy).not.toHaveBeenCalled();
  });

  it('discards unsaved changes when clicking Cancel and shows persisted state when reopened', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const seller = makeSeller();

    const { rerender } = render(
      <SellerModal
        isOpen
        onClose={onClose}
        onSaved={vi.fn()}
        seller={seller}
      />,
    );

    const dialog = screen.getByRole('dialog');
    const editOrders = within(dialog).getByRole('checkbox', { name: 'Editar Pedidos' });
    expect(editOrders).not.toBeChecked();

    await user.click(editOrders);
    expect(editOrders).toBeChecked();

    await user.click(within(dialog).getByRole('button', { name: /cancelar/i }));
    expect(onClose).toHaveBeenCalledTimes(1);

    rerender(
      <SellerModal
        isOpen={false}
        onClose={onClose}
        onSaved={vi.fn()}
        seller={seller}
      />,
    );
    rerender(
      <SellerModal
        isOpen
        onClose={onClose}
        onSaved={vi.fn()}
        seller={seller}
      />,
    );

    expect(
      within(screen.getByRole('dialog')).getByRole('checkbox', { name: 'Editar Pedidos' }),
    ).not.toBeChecked();
  });

  it('sends the updated permissions matrix when saving', async () => {
    const user = userEvent.setup();
    const onSaved = vi.fn();
    const seller = makeSeller();
    const expectedPermissions: UserPermissions = {
      orders: { read: true, create: true, update: true, delete: false },
      products: { read: true, create: true, update: false, delete: false },
      customers: { read: true, create: false, update: false, delete: false },
    };

    const updateSpy = vi
      .spyOn(sellersApi, 'updateSeller')
      .mockResolvedValue({ ...seller, permissions: expectedPermissions });

    render(
      <SellerModal
        isOpen
        onClose={vi.fn()}
        onSaved={onSaved}
        seller={seller}
      />,
    );

    const dialog = screen.getByRole('dialog');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Editar Pedidos' }));
    await user.click(within(dialog).getByRole('checkbox', { name: 'Criar Produtos' }));
    await user.click(within(dialog).getByRole('button', { name: /salvar alterações/i }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith('sel-1', {
        name: 'Ana Silva',
        email: 'ana@rotasync.dev',
        isActive: true,
        permissions: expectedPermissions,
      });
      expect(onSaved).toHaveBeenCalledTimes(1);
    });
  });
});
