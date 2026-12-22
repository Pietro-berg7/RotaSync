import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { httpClient } from '@/core/api/http-client';
import { runMigrations } from '@/core/database/migrations';
import type { AuthContextValue } from '@/features/auth/auth-context';
import { hasPermission } from '@/features/auth/permissions';
import { OrderRepository } from '@/features/orders/order-repository';
import { OrderFormScreen } from '@/features/orders/screens/order-form-screen';
import { OrdersScreen } from '@/features/orders/screens/orders-screen';
import { SyncScreen } from '@/features/sync/screens/sync-screen';
import { SyncMetaRepository } from '@/features/sync/sync-meta-repository';

import {
  createInMemorySqliteDatabase,
  type InMemorySqliteDatabase,
} from './in-memory-sqlite';

const mockUseAuth = jest.fn<AuthContextValue, []>();
const mockUseNetwork = jest.fn<
  { isOnline: boolean; isInternetReachable: boolean | null },
  []
>();

jest.mock('@/features/auth/auth-context', () => ({
  useAuth: () => mockUseAuth(),
}));

jest.mock('@/providers/network-provider', () => ({
  useNetwork: () => mockUseNetwork(),
}));

const mockPush = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => ({
    push: mockPush,
    back: jest.fn(),
  }),
}));

const SYNC_TIME = '2026-12-22T15:30:00.000Z';

function createAuthMock(
  overrides: Partial<AuthContextValue> = {}
): AuthContextValue {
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

describe('Orders and Sync screens (real SQLite)', () => {
  let db: InMemorySqliteDatabase;
  let httpGetSpy: jest.SpyInstance;
  let httpPostSpy: jest.SpyInstance;

  beforeEach(async () => {
    jest.clearAllMocks();
    mockUseNetwork.mockReturnValue({ isOnline: true, isInternetReachable: true });
    httpGetSpy = jest.spyOn(httpClient, 'get');
    httpPostSpy = jest.spyOn(httpClient, 'post');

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
      `INSERT INTO products (id, sku, name, price, stock_qty, is_active, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['p-1', 'SKU-A', 'Produto A', 12.5, 20, 1, 1, SYNC_TIME, SYNC_TIME]
    );
    await db.runAsync(
      `INSERT INTO products (id, sku, name, price, stock_qty, is_active, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['p-2', 'SKU-B', 'Produto B', 5.0, 15, 1, 1, SYNC_TIME, SYNC_TIME]
    );
    await db.runAsync(
      `INSERT INTO products (id, sku, name, price, stock_qty, is_active, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['p-3', 'SKU-INACTIVE', 'Produto Inativo', 99.0, 10, 0, 1, SYNC_TIME, SYNC_TIME]
    );

    const syncMetaRepo = new SyncMetaRepository(db);
    await syncMetaRepo.setLastCatalogSyncAt(SYNC_TIME, SYNC_TIME);
  });

  afterEach(() => {
    httpGetSpy.mockRestore();
    httpPostSpy.mockRestore();
    db.close();
  });

  describe('OrderFormScreen', () => {
    it('creates an offline order with 2 × R$ 12,50 + 1 × R$ 5,00 = R$ 30,00 and persists pending order in SQLite', async () => {
      const notifyDataChanged = jest.fn();
      const onSaved = jest.fn();

      mockUseNetwork.mockReturnValue({ isOnline: false, isInternetReachable: false });
      mockUseAuth.mockReturnValue(
        createAuthMock({
          db,
          notifyDataChanged,
        })
      );

      render(<OrderFormScreen onSaved={onSaved} />);

      expect(await screen.findByText('Supermercado Sol', {}, { timeout: 5000 })).toBeOnTheScreen();
      expect(await screen.findByText('Produto A', {}, { timeout: 5000 })).toBeOnTheScreen();
      expect(await screen.findByText('Produto B', {}, { timeout: 5000 })).toBeOnTheScreen();

      // Inactive product should not be listed
      expect(screen.queryByText('Produto Inativo')).not.toBeOnTheScreen();

      // Select customer
      fireEvent.press(screen.getByText('Supermercado Sol'));

      // Add Produto A twice (2 × R$ 12,50) and Produto B once (1 × R$ 5,00)
      fireEvent.press(screen.getByLabelText('Adicionar Produto A'));
      fireEvent.press(screen.getByLabelText('Adicionar Produto A'));
      fireEvent.press(screen.getByLabelText('Adicionar Produto B'));

      await waitFor(() => {
        expect(screen.getByText('Total estimado: R$ 30,00')).toBeOnTheScreen();
      });

      fireEvent.press(screen.getByRole('button', { name: 'Salvar pedido' }));

      await waitFor(() => {
        expect(notifyDataChanged).toHaveBeenCalledTimes(1);
        expect(onSaved).toHaveBeenCalledTimes(1);
      });

      const orderRepo = new OrderRepository(db);
      const savedOrders = await orderRepo.findAll({ ownerUserId: 'u-1' });
      expect(savedOrders).toHaveLength(1);

      const saved = savedOrders[0];
      expect(saved.syncStatus).toBe('pending');
      expect(saved.serverStatus).toBeNull();
      expect(saved.total).toBe(30);
      expect(saved.clientRequestId).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
      );
      expect(saved.createdAtDevice).toBeTruthy();
      expect(saved.items).toHaveLength(2);
      expect(httpGetSpy).not.toHaveBeenCalled();
      expect(httpPostSpy).not.toHaveBeenCalled();
    }, 15000);

    it('blocks creation when orders.create permission is revoked', () => {
      mockUseAuth.mockReturnValue(
        createAuthMock({
          db,
          can: (resource, action) =>
            !(resource === 'orders' && action === 'create'),
        })
      );

      render(<OrderFormScreen />);

      expect(screen.getByText('Acesso não permitido')).toBeOnTheScreen();
      expect(
        screen.getByText(/Você precisa das permissões de criar pedidos/)
      ).toBeOnTheScreen();
    });
  });

  describe('OrdersScreen', () => {
    it('shows distinct syncStatus and serverStatus badges, filters by syncStatus, and handles ORDER_DELETED vs editable failed order', async () => {
      const orderRepo = new OrderRepository(db);
      const onEditOrder = jest.fn();

      const syncedOrder = await orderRepo.createLocalOrder({
        ownerUserId: 'u-1',
        customerId: 'c-1',
        customerName: 'Supermercado Sol',
        items: [
          {
            productId: 'p-1',
            productSku: 'SKU-A',
            productName: 'Produto A',
            quantity: 1,
            unitPriceSnapshot: 12.5,
          },
        ],
      });
      await orderRepo.markAsSynced(syncedOrder.id, {
        id: 'srv-1',
        number: 42,
        clientRequestId: syncedOrder.clientRequestId,
        customerId: 'c-1',
        customerName: 'Supermercado Sol',
        sellerId: 'u-1',
        sellerName: 'Vendedor Rota',
        status: 'Approved',
        notes: null,
        total: 12.5,
        createdAtDevice: syncedOrder.createdAtDevice,
        syncedAt: SYNC_TIME,
        version: 1,
        items: [],
      });

      const deletedOrder = await orderRepo.createLocalOrder({
        ownerUserId: 'u-1',
        customerId: 'c-1',
        customerName: 'Cliente Excluido',
        items: [
          {
            productId: 'p-2',
            productSku: 'SKU-B',
            productName: 'Produto B',
            quantity: 1,
            unitPriceSnapshot: 5,
          },
        ],
      });
      await orderRepo.markAsFailed(
        deletedOrder.id,
        'Pedido removido pelo administrador.',
        'ORDER_DELETED'
      );

      const validationFailedOrder = await orderRepo.createLocalOrder({
        ownerUserId: 'u-1',
        customerId: 'c-1',
        customerName: 'Cliente Validacao',
        items: [
          {
            productId: 'p-1',
            productSku: 'SKU-A',
            productName: 'Produto A',
            quantity: 2,
            unitPriceSnapshot: 12.5,
          },
        ],
      });
      await orderRepo.markAsFailed(
        validationFailedOrder.id,
        'Estoque insuficiente para o item.',
        'VALIDATION_ERROR'
      );

      mockUseAuth.mockReturnValue(createAuthMock({ db }));

      render(<OrdersScreen onEditOrder={onEditOrder} />);

      expect(await screen.findByText('Pedido #42', {}, { timeout: 5000 })).toBeOnTheScreen();
      expect(await screen.findByText('Cliente Excluido', {}, { timeout: 5000 })).toBeOnTheScreen();
      expect(await screen.findByText('Cliente Validacao', {}, { timeout: 5000 })).toBeOnTheScreen();

      // Distinct syncStatus and serverStatus badges
      expect(screen.getByText('Sincronizado')).toBeOnTheScreen();
      expect(screen.getAllByText('Aprovado')).toHaveLength(2); // 1 filter chip + 1 order badge
      expect(screen.getAllByText('Com falha')).toHaveLength(3); // 1 filter chip + 2 order badges

      // ORDER_DELETED warning and exactly one "Editar e reenviar" button (only for validation error)
      expect(
        screen.getByText('Chave excluída — não pode ser reenviado.')
      ).toBeOnTheScreen();
      const editButtons = screen.getAllByRole('button', {
        name: 'Editar e reenviar',
      });
      expect(editButtons).toHaveLength(1);
      fireEvent.press(editButtons[0]);
      expect(onEditOrder).toHaveBeenCalledWith(validationFailedOrder.id);

      // Filter by Sincronizados
      fireEvent.press(screen.getByRole('button', { name: 'Sincronizados' }));

      await waitFor(
        () => {
          expect(screen.getByText('Pedido #42')).toBeOnTheScreen();
          expect(screen.queryByText('Cliente Excluido')).not.toBeOnTheScreen();
          expect(screen.queryByText('Cliente Validacao')).not.toBeOnTheScreen();
        },
        { timeout: 5000 }
      );
    }, 15000);

    it('hides list when orders.read permission is revoked', () => {
      mockUseAuth.mockReturnValue(
        createAuthMock({
          db,
          can: (resource, action) =>
            !(resource === 'orders' && action === 'read'),
        })
      );

      render(<OrdersScreen />);

      expect(screen.getByText('Acesso não permitido')).toBeOnTheScreen();
      expect(
        screen.getByText('Você não tem permissão para consultar pedidos.')
      ).toBeOnTheScreen();
    });
  });

  describe('SyncScreen logout with pending orders', () => {
    it('syncs before logout and logs out when 0 pending orders remain', async () => {
      const orderRepo = new OrderRepository(db);
      const pendingOrder = await orderRepo.createLocalOrder({
        ownerUserId: 'u-1',
        customerId: 'c-1',
        customerName: 'Supermercado Sol',
        items: [
          {
            productId: 'p-1',
            productSku: 'SKU-A',
            productName: 'Produto A',
            quantity: 1,
            unitPriceSnapshot: 12.5,
          },
        ],
      });

      const logoutMock = jest
        .fn()
        .mockResolvedValueOnce({ status: 'pending_orders', pendingCount: 1 })
        .mockResolvedValueOnce({ status: 'logged_out' });

      const triggerSyncMock = jest.fn(async () => {
        await orderRepo.markAsSynced(pendingOrder.id, {
          id: 'srv-10',
          number: 100,
          clientRequestId: pendingOrder.clientRequestId,
          customerId: 'c-1',
          customerName: 'Supermercado Sol',
          sellerId: 'u-1',
          sellerName: 'Vendedor Rota',
          status: 'Pending',
          notes: null,
          total: 12.5,
          createdAtDevice: pendingOrder.createdAtDevice,
          syncedAt: SYNC_TIME,
          version: 1,
          items: [],
        });

        return {
          skippedOffline: false,
          queue: {
            attemptedCount: 1,
            syncedCount: 1,
            failedCount: 0,
            stoppedBy: null,
            lastErrorMessage: null,
          },
          catalog: null,
          serverOrdersCount: 1,
          blockedByCreatePermission: false,
          error: null,
        };
      });

      mockUseNetwork.mockReturnValue({ isOnline: true, isInternetReachable: true });
      mockUseAuth.mockReturnValue(
        createAuthMock({
          db,
          logout: logoutMock,
          triggerSync: triggerSyncMock,
        })
      );

      render(<SyncScreen />);

      fireEvent.press(screen.getByRole('button', { name: 'Sair' }));

      await waitFor(() => {
        expect(
          screen.getByText('Pedidos pendentes no aparelho')
        ).toBeOnTheScreen();
        expect(
          screen.getByRole('button', { name: 'Sincronizar antes de sair' })
        ).toBeOnTheScreen();
      });

      fireEvent.press(
        screen.getByRole('button', { name: 'Sincronizar antes de sair' })
      );

      await waitFor(() => {
        expect(triggerSyncMock).toHaveBeenCalledTimes(1);
        expect(logoutMock).toHaveBeenCalledTimes(2);
      });
    });

    it('keeps modal open with error and Descartar e sair when sync fails to clear pendings', async () => {
      const orderRepo = new OrderRepository(db);
      await orderRepo.createLocalOrder({
        ownerUserId: 'u-1',
        customerId: 'c-1',
        customerName: 'Supermercado Sol',
        items: [
          {
            productId: 'p-1',
            productSku: 'SKU-A',
            productName: 'Produto A',
            quantity: 1,
            unitPriceSnapshot: 12.5,
          },
        ],
      });

      const logoutMock = jest
        .fn()
        .mockResolvedValueOnce({ status: 'pending_orders', pendingCount: 1 });

      const triggerSyncMock = jest.fn(async () => ({
        skippedOffline: false,
        queue: {
          attemptedCount: 1,
          syncedCount: 0,
          failedCount: 0,
          stoppedBy: 'network' as const,
          lastErrorMessage: 'Sem resposta do servidor',
        },
        catalog: null,
        serverOrdersCount: 0,
        blockedByCreatePermission: false,
        error: 'Sem resposta do servidor',
      }));

      mockUseNetwork.mockReturnValue({ isOnline: true, isInternetReachable: true });
      mockUseAuth.mockReturnValue(
        createAuthMock({
          db,
          logout: logoutMock,
          triggerSync: triggerSyncMock,
        })
      );

      render(<SyncScreen />);

      fireEvent.press(screen.getByRole('button', { name: 'Sair' }));

      await waitFor(() => {
        expect(
          screen.getByRole('button', { name: 'Sincronizar antes de sair' })
        ).toBeOnTheScreen();
      });

      fireEvent.press(
        screen.getByRole('button', { name: 'Sincronizar antes de sair' })
      );

      await waitFor(() => {
        expect(triggerSyncMock).toHaveBeenCalledTimes(1);
        expect(
          screen.getByText(/Sem resposta do servidor/)
        ).toBeOnTheScreen();
        expect(
          screen.getByRole('button', { name: 'Descartar e sair' })
        ).toBeOnTheScreen();
      });

      // Should NOT have called logout a second time
      expect(logoutMock).toHaveBeenCalledTimes(1);
    });
  });
});
