import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { httpClient } from '@/core/api/http-client';
import { runMigrations } from '@/core/database/migrations';
import type { AuthContextValue } from '@/features/auth/auth-context';
import { hasPermission } from '@/features/auth/permissions';
import { LoginScreen } from '@/features/auth/screens/login-screen';
import { CustomersScreen } from '@/features/customers/screens/customers-screen';
import { ProductsScreen } from '@/features/products/screens/products-screen';
import { SyncScreen } from '@/features/sync/screens/sync-screen';
import { SyncMetaRepository } from '@/features/sync/sync-meta-repository';
import { formatDateTime } from '@/shared/utils/format';

import {
  createInMemorySqliteDatabase,
  type InMemorySqliteDatabase,
} from './in-memory-sqlite';

const mockUseAuth = jest.fn<AuthContextValue, []>();
const mockUseNetwork = jest.fn<{ isOnline: boolean; isInternetReachable: boolean | null }, []>();

jest.mock('@/features/auth/auth-context', () => ({
  useAuth: () => mockUseAuth(),
}));

jest.mock('@/providers/network-provider', () => ({
  useNetwork: () => mockUseNetwork(),
}));

const SYNC_TIME = '2026-12-22T15:30:00.000Z';

function createAuthMock(overrides: Partial<AuthContextValue> = {}): AuthContextValue {
  const defaultUser = overrides.user ?? {
    id: 'u-1',
    name: 'Vendedor Rota',
    email: 'seller@rotasync.dev',
    role: 'Seller' as const,
  };

  return {
    user: defaultUser,
    isLoading: false,
    sessionExpiredMessage: null,
    clearSessionExpiredMessage: jest.fn(),
    login: jest.fn(),
    logout: jest.fn(async () => ({ status: 'logged_out' as const })),
    can: (resource, action) => hasPermission(defaultUser, resource, action),
    refreshPermissions: jest.fn(async () => undefined),
    db: null,
    catalogSyncService: null,
    syncEngine: null,
    syncRevision: 0,
    isSyncing: false,
    lastSyncResult: null,
    notifyDataChanged: jest.fn(),
    triggerSync: jest.fn(async () => ({
      skippedOffline: false,
      queue: null,
      catalog: null,
      serverOrdersCount: 0,
      blockedByCreatePermission: false,
      error: null,
    })),
    ...overrides,
  };
}

describe('Mobile screens', () => {
  let httpGetSpy: jest.SpyInstance;

  beforeEach(() => {
    jest.clearAllMocks();
    mockUseNetwork.mockReturnValue({ isOnline: true, isInternetReachable: true });
    httpGetSpy = jest.spyOn(httpClient, 'get');
  });

  afterEach(() => {
    httpGetSpy.mockRestore();
  });

  describe('LoginScreen', () => {
    it('fills demo credentials without auto-submitting and submits when tapping Entrar', async () => {
      const loginMock = jest.fn(async () => ({
        status: 'authenticated' as const,
        user: {
          id: 'u-1',
          name: 'Vendedor',
          email: 'seller@rotasync.dev',
          role: 'Seller' as const,
        },
      }));
      const clearExpiredMock = jest.fn();

      mockUseAuth.mockReturnValue(
        createAuthMock({
          login: loginMock,
          clearSessionExpiredMessage: clearExpiredMock,
        })
      );

      render(<LoginScreen />);

      fireEvent.press(screen.getByText('Preencher Vendedor de teste'));

      expect(screen.getByDisplayValue('seller@rotasync.dev')).toBeOnTheScreen();
      expect(screen.getByDisplayValue('Seller@123')).toBeOnTheScreen();
      expect(loginMock).not.toHaveBeenCalled();

      fireEvent.press(screen.getByText('Entrar'));

      await waitFor(() => {
        expect(loginMock).toHaveBeenCalledTimes(1);
        expect(loginMock).toHaveBeenCalledWith('seller@rotasync.dev', 'Seller@123');
      });

      fireEvent.press(screen.getByText('Preencher Admin de teste'));

      await waitFor(() => {
        expect(screen.getByDisplayValue('admin@rotasync.dev')).toBeOnTheScreen();
        expect(screen.getByDisplayValue('Admin@123')).toBeOnTheScreen();
      });
      expect(loginMock).toHaveBeenCalledTimes(1);
    }, 15000);

    it('displays sessionExpiredMessage banner when present', () => {
      mockUseAuth.mockReturnValue(
        createAuthMock({
          sessionExpiredMessage: 'Sua sessão expirou. Faça login novamente.',
        })
      );

      render(<LoginScreen />);

      expect(
        screen.getByText('Sua sessão expirou. Faça login novamente.')
      ).toBeOnTheScreen();
    });
  });

  describe('Catalog and Sync screens (real SQLite)', () => {
    let db: InMemorySqliteDatabase;

    beforeEach(async () => {
      db = await createInMemorySqliteDatabase();
      await runMigrations(db);

      await db.runAsync(
        `INSERT INTO customers (id, name, document, email, phone, city, state, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          'c-1',
          'Supermercado Sol',
          '12345678000190',
          'sol@mercado.com',
          '11999991111',
          'São Paulo',
          'SP',
          SYNC_TIME,
          SYNC_TIME,
        ]
      );
      await db.runAsync(
        `INSERT INTO customers (id, name, document, email, phone, city, state, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          'c-2',
          'Padaria Estrela',
          '98765432100',
          'estrela@padaria.com',
          '21988882222',
          'Rio de Janeiro',
          'RJ',
          SYNC_TIME,
          SYNC_TIME,
        ]
      );

      await db.runAsync(
        `INSERT INTO products (id, sku, name, price, stock_qty, is_active, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['p-1', 'SKU-CAFE-01', 'Café Torrado 500g', 24.9, 12, 1, 1, SYNC_TIME, SYNC_TIME]
      );
      await db.runAsync(
        `INSERT INTO products (id, sku, name, price, stock_qty, is_active, version, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ['p-2', 'SKU-OLEO-02', 'Óleo de Soja 900ml', 8.5, 3, 1, 1, SYNC_TIME, SYNC_TIME]
      );

      const syncMetaRepo = new SyncMetaRepository(db);
      await syncMetaRepo.setLastCatalogSyncAt(SYNC_TIME, SYNC_TIME);
    });

    afterEach(() => {
      db.close();
    });

    it('CustomersScreen renders SQLite customers offline and filters locally without HTTP calls', async () => {
      mockUseNetwork.mockReturnValue({ isOnline: false, isInternetReachable: false });
      mockUseAuth.mockReturnValue(createAuthMock({ db }));

      render(<CustomersScreen />);

      await waitFor(() => {
        expect(screen.getByText('Supermercado Sol')).toBeOnTheScreen();
        expect(screen.getByText('Padaria Estrela')).toBeOnTheScreen();
      });

      expect(screen.getByText('Offline')).toBeOnTheScreen();

      const searchInput = screen.getByPlaceholderText(
        'Buscar por nome, CPF/CNPJ ou cidade'
      );
      fireEvent.changeText(searchInput, '98765432100');

      await waitFor(() => {
        expect(screen.getByText('Padaria Estrela')).toBeOnTheScreen();
        expect(screen.queryByText('Supermercado Sol')).not.toBeOnTheScreen();
      });

      fireEvent.changeText(searchInput, 'sol');

      await waitFor(() => {
        expect(screen.getByText('Supermercado Sol')).toBeOnTheScreen();
        expect(screen.queryByText('Padaria Estrela')).not.toBeOnTheScreen();
      });

      expect(httpGetSpy).toHaveBeenCalledTimes(0);
    });

    it('ProductsScreen renders SQLite products offline with BRL price and stock badge, filtering locally without HTTP calls', async () => {
      mockUseNetwork.mockReturnValue({ isOnline: false, isInternetReachable: false });
      mockUseAuth.mockReturnValue(createAuthMock({ db }));

      render(<ProductsScreen />);

      await waitFor(() => {
        expect(screen.getByText('Café Torrado 500g')).toBeOnTheScreen();
        expect(screen.getByText('Óleo de Soja 900ml')).toBeOnTheScreen();
      });

      expect(screen.getByText('R$ 24,90')).toBeOnTheScreen();
      expect(screen.getByText('R$ 8,50')).toBeOnTheScreen();
      expect(screen.getByText('Estoque: 12')).toBeOnTheScreen();
      expect(screen.getByText('Estoque: 3')).toBeOnTheScreen();

      const searchInput = screen.getByPlaceholderText('Buscar por nome ou SKU');
      fireEvent.changeText(searchInput, 'SKU-OLEO');

      await waitFor(() => {
        expect(screen.getByText('Óleo de Soja 900ml')).toBeOnTheScreen();
        expect(screen.queryByText('Café Torrado 500g')).not.toBeOnTheScreen();
      });

      expect(httpGetSpy).toHaveBeenCalledTimes(0);
    });

    it('SyncScreen disables sync while offline, shows last sync date, and guards logout with confirmation modal', async () => {
      const logoutMock = jest
        .fn()
        .mockResolvedValueOnce({ status: 'pending_orders', pendingCount: 2 })
        .mockResolvedValueOnce({ status: 'logged_out' });

      mockUseNetwork.mockReturnValue({ isOnline: false, isInternetReachable: false });
      mockUseAuth.mockReturnValue(
        createAuthMock({
          db,
          logout: logoutMock,
        })
      );

      render(<SyncScreen />);

      await waitFor(() => {
        expect(
          screen.getByText(`Última sincronização: ${formatDateTime(SYNC_TIME)}`)
        ).toBeOnTheScreen();
      });

      expect(screen.getByText('Offline')).toBeOnTheScreen();

      const syncButton = screen.getByRole('button', {
        name: 'Sincronizar',
      });
      expect(syncButton).toBeDisabled();

      fireEvent.press(screen.getByRole('button', { name: 'Sair' }));

      await waitFor(() => {
        expect(logoutMock).toHaveBeenCalledTimes(1);
        expect(
          screen.getByText('Pedidos pendentes no aparelho')
        ).toBeOnTheScreen();
        expect(
          screen.getByText(/Existem 2 pedido\(s\) pendente\(s\) ou com falha/)
        ).toBeOnTheScreen();
      });

      fireEvent.press(screen.getByRole('button', { name: 'Descartar e sair' }));

      await waitFor(() => {
        expect(logoutMock).toHaveBeenCalledTimes(2);
        expect(logoutMock).toHaveBeenLastCalledWith({
          forceDiscardPending: true,
        });
      });
    });
  });
});
