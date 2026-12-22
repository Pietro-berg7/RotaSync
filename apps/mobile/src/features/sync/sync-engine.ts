import { extractErrorMessage } from '@/core/api/api-error';
import type { ISqliteDatabase } from '@/core/database/types';
import { getSessionEpoch } from '@/features/auth/session-epoch';
import { OrderRepository } from '@/features/orders/order-repository';

import type { CatalogSyncService } from './catalog-sync-service';
import type { OrderQueueSyncResult, OrderSyncService } from './order-sync-service';
import type { OrderStatusSyncService } from './order-status-sync-service';
import type { CatalogSyncResult } from './types';

export interface SyncAllOptions {
  ownerUserId: string;
  isOnline: boolean;
  canCreateOrders: boolean;
  canReadOrders: boolean;
}

export interface SyncAllResult {
  skippedOffline: boolean;
  queue: OrderQueueSyncResult | null;
  catalog: CatalogSyncResult | null;
  serverOrdersCount: number;
  blockedByCreatePermission: boolean;
  error: string | null;
}

export interface SyncEngineOptions {
  db: ISqliteDatabase;
  catalogSyncService: CatalogSyncService;
  orderSyncService: OrderSyncService;
  orderStatusSyncService: OrderStatusSyncService;
  refreshPermissions?: () => Promise<void> | void;
  getSessionEpoch?: () => number;
}

export class SyncEngine {
  private readonly orderRepository: OrderRepository;
  private readonly catalogSyncService: CatalogSyncService;
  private readonly orderSyncService: OrderSyncService;
  private readonly orderStatusSyncService: OrderStatusSyncService;
  private readonly refreshPermissions?: () => Promise<void> | void;
  private readonly getSessionEpoch: () => number;
  private activeSync: Promise<SyncAllResult> | null = null;

  constructor(options: SyncEngineOptions) {
    this.orderRepository = new OrderRepository(options.db);
    this.catalogSyncService = options.catalogSyncService;
    this.orderSyncService = options.orderSyncService;
    this.orderStatusSyncService = options.orderStatusSyncService;
    this.refreshPermissions = options.refreshPermissions;
    this.getSessionEpoch = options.getSessionEpoch ?? getSessionEpoch;
  }

  get isSyncing(): boolean {
    return this.activeSync !== null;
  }

  syncAll(options: SyncAllOptions): Promise<SyncAllResult> {
    if (!options.isOnline) {
      return Promise.resolve({
        skippedOffline: true,
        queue: null,
        catalog: null,
        serverOrdersCount: 0,
        blockedByCreatePermission: false,
        error: null,
      });
    }

    if (this.activeSync) {
      return this.activeSync;
    }

    this.activeSync = this.executeSyncAll(options).finally(() => {
      this.activeSync = null;
    });

    return this.activeSync;
  }

  private async executeSyncAll(options: SyncAllOptions): Promise<SyncAllResult> {
    const startEpoch = this.getSessionEpoch();
    let queue: OrderQueueSyncResult | null = null;
    let catalog: CatalogSyncResult | null = null;
    let serverOrdersCount = 0;
    let blockedByCreatePermission = false;
    let error: string | null = null;

    // Phase 1: Pending orders queue (strict FIFO)
    if (options.canCreateOrders) {
      queue = await this.orderSyncService.processPendingQueue(options.ownerUserId);

      if (this.getSessionEpoch() !== startEpoch) {
        return {
          skippedOffline: false,
          queue,
          catalog: null,
          serverOrdersCount: 0,
          blockedByCreatePermission: false,
          error: null,
        };
      }

      if (queue.stoppedBy === 'permission') {
        blockedByCreatePermission = true;
        await this.refreshPermissions?.();
      } else if (
        queue.stoppedBy === 'network' ||
        queue.stoppedBy === 'server' ||
        queue.stoppedBy === 'auth'
      ) {
        return {
          skippedOffline: false,
          queue,
          catalog: null,
          serverOrdersCount: 0,
          blockedByCreatePermission: false,
          error: queue.lastErrorMessage,
        };
      }
    } else {
      const pending = await this.orderRepository.findPendingInOrder(options.ownerUserId);
      if (pending.length > 0) {
        blockedByCreatePermission = true;
      }
    }

    if (this.getSessionEpoch() !== startEpoch) {
      return {
        skippedOffline: false,
        queue,
        catalog: null,
        serverOrdersCount: 0,
        blockedByCreatePermission,
        error: null,
      };
    }

    // Phase 2: Catalog snapshot (source of truth for products.stock_qty)
    try {
      catalog = await this.catalogSyncService.syncCatalog();
    } catch (catalogError) {
      if (this.getSessionEpoch() !== startEpoch) {
        return {
          skippedOffline: false,
          queue,
          catalog: null,
          serverOrdersCount: 0,
          blockedByCreatePermission,
          error: null,
        };
      }
      error = extractErrorMessage(catalogError);
      return {
        skippedOffline: false,
        queue,
        catalog: null,
        serverOrdersCount: 0,
        blockedByCreatePermission,
        error,
      };
    }

    if (this.getSessionEpoch() !== startEpoch) {
      return {
        skippedOffline: false,
        queue,
        catalog: null,
        serverOrdersCount: 0,
        blockedByCreatePermission,
        error: null,
      };
    }

    // Phase 3: Server orders commercial status sync
    if (options.canReadOrders) {
      try {
        serverOrdersCount = await this.orderStatusSyncService.syncServerOrders(options.ownerUserId);
      } catch (statusError) {
        if (this.getSessionEpoch() !== startEpoch) {
          return {
            skippedOffline: false,
            queue,
            catalog,
            serverOrdersCount: 0,
            blockedByCreatePermission,
            error: null,
          };
        }
        error = extractErrorMessage(statusError);
      }
    }

    return {
      skippedOffline: false,
      queue,
      catalog,
      serverOrdersCount,
      blockedByCreatePermission,
      error,
    };
  }
}
