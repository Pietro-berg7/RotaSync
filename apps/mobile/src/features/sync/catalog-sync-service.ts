import type { ISqliteDatabase } from '@/core/database/types';

import { fetchCatalogSnapshot } from './sync-api';
import { SyncMetaRepository } from './sync-meta-repository';
import type { CatalogSnapshotResponse, CatalogSyncResult } from './types';

export interface CatalogSyncServiceOptions {
  db: ISqliteDatabase;
  fetchSnapshot?: () => Promise<CatalogSnapshotResponse>;
}

function validateSnapshot(snapshot: CatalogSnapshotResponse): void {
  if (!snapshot || typeof snapshot !== 'object') {
    throw new Error('Snapshot de catálogo inválido: payload ausente.');
  }
  if (!Array.isArray(snapshot.customers)) {
    throw new Error('Snapshot de catálogo inválido: lista de clientes ausente.');
  }
  if (!Array.isArray(snapshot.products)) {
    throw new Error('Snapshot de catálogo inválido: lista de produtos ausente.');
  }
  if (typeof snapshot.serverTime !== 'string' || snapshot.serverTime.trim().length === 0) {
    throw new Error('Snapshot de catálogo inválido: serverTime ausente.');
  }
}

export class CatalogSyncService {
  private readonly db: ISqliteDatabase;
  private readonly fetchSnapshot: () => Promise<CatalogSnapshotResponse>;
  private readonly syncMetaRepository: SyncMetaRepository;
  private activeSync: Promise<CatalogSyncResult> | null = null;

  constructor(options: CatalogSyncServiceOptions) {
    this.db = options.db;
    this.fetchSnapshot = options.fetchSnapshot ?? fetchCatalogSnapshot;
    this.syncMetaRepository = new SyncMetaRepository(options.db);
  }

  get isSyncing(): boolean {
    return this.activeSync !== null;
  }

  syncCatalog(): Promise<CatalogSyncResult> {
    if (this.activeSync) {
      return this.activeSync;
    }

    this.activeSync = this.executeSync().finally(() => {
      this.activeSync = null;
    });

    return this.activeSync;
  }

  private async executeSync(): Promise<CatalogSyncResult> {
    // 1. Download snapshot OUTSIDE the SQLite transaction.
    const snapshot = await this.fetchSnapshot();

    // 2. Validate minimal contract before modifying local tables.
    validateSnapshot(snapshot);

    // 3. Replace catalog atomically without touching orders or order_items.
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync('DELETE FROM customers');

      for (const customer of snapshot.customers) {
        await this.db.runAsync(
          `INSERT INTO customers (id, name, document, email, phone, city, state, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            customer.id,
            customer.name,
            customer.document,
            customer.email ?? null,
            customer.phone ?? null,
            customer.city ?? null,
            customer.state ?? null,
            customer.createdAt,
            customer.updatedAt,
          ]
        );
      }

      await this.db.runAsync('DELETE FROM products');

      for (const product of snapshot.products) {
        await this.db.runAsync(
          `INSERT INTO products (id, sku, name, price, stock_qty, is_active, version, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            product.id,
            product.sku,
            product.name,
            product.price,
            product.stockQty,
            product.isActive ? 1 : 0,
            product.version ?? 0,
            product.createdAt,
            product.updatedAt,
          ]
        );
      }

      // 4. Update sync watermark ONLY at the very end of the successful transaction.
      await this.syncMetaRepository.setLastCatalogSyncAt(snapshot.serverTime, snapshot.serverTime);
    });

    return {
      customersCount: snapshot.customers.length,
      productsCount: snapshot.products.length,
      serverTime: snapshot.serverTime,
    };
  }
}
