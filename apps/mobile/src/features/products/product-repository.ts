import type { ISqliteDatabase } from '@/core/database/types';

import type { LocalProduct } from './types';

interface ProductRow {
  id: string;
  sku: string;
  name: string;
  price: number;
  stock_qty: number;
  is_active: number;
  version: number;
  created_at: string;
  updated_at: string;
}

function mapProductRow(row: ProductRow): LocalProduct {
  return {
    id: row.id,
    sku: row.sku,
    name: row.name,
    price: row.price,
    stockQty: row.stock_qty,
    isActive: row.is_active === 1,
    version: row.version,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class ProductRepository {
  constructor(private readonly db: ISqliteDatabase) {}

  async findAll(search?: string): Promise<LocalProduct[]> {
    const trimmed = search?.trim() ?? '';

    if (trimmed.length === 0) {
      const rows = await this.db.getAllAsync<ProductRow>(
        `SELECT id, sku, name, price, stock_qty, is_active, version, created_at, updated_at
         FROM products
         ORDER BY name ASC`
      );
      return rows.map(mapProductRow);
    }

    const loweredPattern = `%${trimmed.toLowerCase()}%`;
    const rows = await this.db.getAllAsync<ProductRow>(
      `SELECT id, sku, name, price, stock_qty, is_active, version, created_at, updated_at
       FROM products
       WHERE LOWER(name) LIKE ?
          OR LOWER(sku) LIKE ?
       ORDER BY name ASC`,
      [loweredPattern, loweredPattern]
    );
    return rows.map(mapProductRow);
  }

  async count(): Promise<number> {
    const row = await this.db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM products`
    );
    return row?.count ?? 0;
  }
}
