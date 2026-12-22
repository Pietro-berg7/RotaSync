import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AdminGuard } from '../app/guards';
import * as dashboardApi from '../features/dashboard/dashboard-api';
import { DashboardPage } from '../features/dashboard/dashboard-page';
import { getPresetDateRange } from '../features/dashboard/date-range';
import type { DashboardSummaryDto } from '../features/dashboard/types';

const mockUseAuth = vi.fn();

vi.mock('../features/auth/auth-store', () => ({
  useAuth: () => mockUseAuth(),
}));

const sampleSummary: DashboardSummaryDto = {
  totalSales: 12500.5,
  orderCount: 10,
  averageTicket: 1250.05,
  salesByDay: [
    { date: '2026-12-20', totalSales: 5000, orderCount: 4 },
    { date: '2026-12-21', totalSales: 7500.5, orderCount: 6 },
  ],
  topProducts: [
    { productId: 'p1', sku: 'SKU-1', name: 'Produto Um', quantitySold: 20, totalAmount: 4000 },
    { productId: 'p2', sku: 'SKU-2', name: 'Produto Dois', quantitySold: 15, totalAmount: 3000 },
    { productId: 'p3', sku: 'SKU-3', name: 'Produto Três', quantitySold: 12, totalAmount: 2400 },
    { productId: 'p4', sku: 'SKU-4', name: 'Produto Quatro', quantitySold: 8, totalAmount: 1600 },
    { productId: 'p5', sku: 'SKU-5', name: 'Produto Cinco', quantitySold: 5, totalAmount: 1500.5 },
  ],
};

function renderWithProviders(ui: React.ReactElement, initialEntry = '/dashboard') {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('DashboardPage and AdminGuard', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mockUseAuth.mockReturnValue({
      isAdmin: true,
      isAuthenticated: true,
      isBootstrapping: false,
    });
  });

  it('renders 3 KPI cards and top 5 products ranking', async () => {
    vi.spyOn(dashboardApi, 'getDashboardSummary').mockResolvedValue(sampleSummary);

    renderWithProviders(<DashboardPage />);

    expect(await screen.findByText('Total vendido')).toBeInTheDocument();
    expect(screen.getByText(/12\.500,50/)).toBeInTheDocument();
    expect(screen.getByText('Pedidos')).toBeInTheDocument();
    expect(screen.getByText('10')).toBeInTheDocument();
    expect(screen.getByText('Ticket médio')).toBeInTheDocument();
    expect(screen.getByText(/1\.250,05/)).toBeInTheDocument();

    expect(screen.getByText('Vendas por dia')).toBeInTheDocument();
    expect(screen.getByText('Produtos mais vendidos')).toBeInTheDocument();

    expect(screen.getByText('#1')).toBeInTheDocument();
    expect(screen.getByText('Produto Um')).toBeInTheDocument();
    expect(screen.getByText('#5')).toBeInTheDocument();
    expect(screen.getByText('Produto Cinco')).toBeInTheDocument();
  });

  it('shows empty states when period has no sales or top products', async () => {
    vi.spyOn(dashboardApi, 'getDashboardSummary').mockResolvedValue({
      totalSales: 0,
      orderCount: 0,
      averageTicket: 0,
      salesByDay: [],
      topProducts: [],
    });

    renderWithProviders(<DashboardPage />);

    expect(
      await screen.findByText('Nenhuma venda registrada neste período.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Nenhum produto vendido neste período.'),
    ).toBeInTheDocument();
  });

  it('switches between 7 dias, 30 dias, and Personalizado calling API with expected UTC dates', async () => {
    const user = userEvent.setup();
    const summarySpy = vi
      .spyOn(dashboardApi, 'getDashboardSummary')
      .mockResolvedValue(sampleSummary);

    const range30 = getPresetDateRange('30d');
    const range7 = getPresetDateRange('7d');

    renderWithProviders(<DashboardPage />);

    await screen.findByText('Total vendido');
    expect(summarySpy).toHaveBeenCalledWith(range30.from, range30.to);

    const btn30 = screen.getByRole('button', { name: '30 dias' });
    const btn7 = screen.getByRole('button', { name: '7 dias' });
    const btnCustom = screen.getByRole('button', { name: 'Personalizado' });

    expect(btn30).toHaveAttribute('aria-pressed', 'true');
    expect(btn7).toHaveAttribute('aria-pressed', 'false');

    await user.click(btn7);
    await waitFor(() => {
      expect(summarySpy).toHaveBeenCalledWith(range7.from, range7.to);
    });
    expect(btn7).toHaveAttribute('aria-pressed', 'true');

    await user.click(btnCustom);
    expect(btnCustom).toHaveAttribute('aria-pressed', 'true');

    const fromInput = screen.getByLabelText('Data inicial');
    const toInput = screen.getByLabelText('Data final');

    await user.clear(fromInput);
    await user.type(fromInput, '2026-12-01');
    await user.clear(toInput);
    await user.type(toInput, '2026-12-10');

    await waitFor(() => {
      expect(summarySpy).toHaveBeenCalledWith('2026-12-01', '2026-12-10');
    });
  });

  it('shows validation alert and skips API call when Data inicial is after Data final', async () => {
    const user = userEvent.setup();
    const summarySpy = vi
      .spyOn(dashboardApi, 'getDashboardSummary')
      .mockResolvedValue(sampleSummary);

    renderWithProviders(<DashboardPage />);
    await screen.findByText('Total vendido');
    summarySpy.mockClear();

    await user.click(screen.getByRole('button', { name: 'Personalizado' }));

    const fromInput = screen.getByLabelText('Data inicial');
    const toInput = screen.getByLabelText('Data final');

    await user.clear(fromInput);
    await user.type(fromInput, '2026-12-20');
    await user.clear(toInput);
    await user.type(toInput, '2026-12-10');

    expect(
      await screen.findByRole('alert'),
    ).toHaveTextContent('A data inicial não pode ser maior que a data final.');
    expect(summarySpy).not.toHaveBeenCalledWith('2026-12-20', '2026-12-10');
  });

  it('redirects Seller away from /dashboard via AdminGuard without calling getDashboardSummary', async () => {
    mockUseAuth.mockReturnValue({
      isAdmin: false,
      isAuthenticated: true,
      isBootstrapping: false,
    });
    const summarySpy = vi.spyOn(dashboardApi, 'getDashboardSummary');

    renderWithProviders(
      <Routes>
        <Route
          path="/dashboard"
          element={
            <AdminGuard>
              <DashboardPage />
            </AdminGuard>
          }
        />
        <Route path="/orders" element={<div>Lista de pedidos</div>} />
      </Routes>,
      '/dashboard',
    );

    expect(await screen.findByText('Lista de pedidos')).toBeInTheDocument();
    expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
    expect(summarySpy).not.toHaveBeenCalled();
  });
});
