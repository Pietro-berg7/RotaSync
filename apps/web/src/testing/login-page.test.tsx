import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LoginPage } from '../features/auth/login-page';

const mockLogin = vi.fn();

vi.mock('../features/auth/auth-store', () => ({
  useAuth: () => ({
    login: mockLogin,
  }),
}));

function renderLoginPage() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <LoginPage />
    </MemoryRouter>,
  );
}

describe('LoginPage quick-fill demo credentials', () => {
  beforeEach(() => {
    mockLogin.mockReset();
    mockLogin.mockResolvedValue(undefined);
  });

  it('fills Admin demo credentials without auto-submitting', async () => {
    const user = userEvent.setup();
    renderLoginPage();

    const adminButton = screen.getByRole('button', {
      name: 'Preencher Admin de teste',
    });
    await user.click(adminButton);

    expect(screen.getByLabelText('E-mail')).toHaveValue('admin@rotasync.dev');
    expect(screen.getByLabelText('Senha')).toHaveValue('Admin@123');
    expect(mockLogin).not.toHaveBeenCalled();
  });

  it('fills Seller demo credentials without auto-submitting', async () => {
    const user = userEvent.setup();
    renderLoginPage();

    const sellerButton = screen.getByRole('button', {
      name: 'Preencher Vendedor de teste',
    });
    await user.click(sellerButton);

    expect(screen.getByLabelText('E-mail')).toHaveValue('seller@rotasync.dev');
    expect(screen.getByLabelText('Senha')).toHaveValue('Seller@123');
    expect(mockLogin).not.toHaveBeenCalled();
  });

  it('submits the filled credentials when clicking Entrar', async () => {
    const user = userEvent.setup();
    renderLoginPage();

    await user.click(
      screen.getByRole('button', { name: 'Preencher Admin de teste' }),
    );
    await user.click(screen.getByRole('button', { name: 'Entrar' }));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledTimes(1);
      expect(mockLogin).toHaveBeenCalledWith({
        email: 'admin@rotasync.dev',
        password: 'Admin@123',
      });
    });

    await user.click(
      screen.getByRole('button', { name: 'Preencher Vendedor de teste' }),
    );
    await user.click(screen.getByRole('button', { name: 'Entrar' }));

    await waitFor(() => {
      expect(mockLogin).toHaveBeenCalledTimes(2);
      expect(mockLogin).toHaveBeenLastCalledWith({
        email: 'seller@rotasync.dev',
        password: 'Seller@123',
      });
    });
  });
});
