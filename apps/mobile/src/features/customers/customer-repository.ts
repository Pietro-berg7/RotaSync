import type { ISqliteDatabase } from '@/core/database/types';

import type { LocalCustomer } from './types';

interface CustomerRow {
  id: string;
  name: string;
  document: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
  created_at: string;
  updated_at: string;
}

function mapCustomerRow(row: CustomerRow): LocalCustomer {
  return {
    id: row.id,
    name: row.name,
    document: row.document,
    email: row.email ?? null,
    phone: row.phone ?? null,
    city: row.city ?? null,
    state: row.state ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export class CustomerRepository {
  constructor(private readonly db: ISqliteDatabase) {}

  async findAll(search?: string): Promise<LocalCustomer[]> {
    const trimmed = search?.trim() ?? '';

    if (trimmed.length === 0) {
      const rows = await this.db.getAllAsync<CustomerRow>(
        `SELECT id, name, document, email, phone, city, state, created_at, updated_at
         FROM customers
         ORDER BY name ASC`
      );
      return rows.map(mapCustomerRow);
    }

    const loweredPattern = `%${trimmed.toLowerCase()}%`;
    const digitsOnly = trimmed.replace(/\D/g, '');

    if (digitsOnly.length > 0) {
      const rows = await this.db.getAllAsync<CustomerRow>(
        `SELECT id, name, document, email, phone, city, state, created_at, updated_at
         FROM customers
         WHERE LOWER(name) LIKE ?
            OR document LIKE ?
            OR REPLACE(REPLACE(REPLACE(REPLACE(document, '.', ''), '-', ''), '/', ''), ' ', '') LIKE ?
            OR LOWER(COALESCE(city, '')) LIKE ?
         ORDER BY name ASC`,
        [loweredPattern, `%${trimmed}%`, `%${digitsOnly}%`, loweredPattern]
      );
      return rows.map(mapCustomerRow);
    }

    const rows = await this.db.getAllAsync<CustomerRow>(
      `SELECT id, name, document, email, phone, city, state, created_at, updated_at
       FROM customers
       WHERE LOWER(name) LIKE ?
          OR document LIKE ?
          OR LOWER(COALESCE(city, '')) LIKE ?
       ORDER BY name ASC`,
      [loweredPattern, `%${trimmed}%`, loweredPattern]
    );
    return rows.map(mapCustomerRow);
  }

  async count(): Promise<number> {
    const row = await this.db.getFirstAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM customers`
    );
    return row?.count ?? 0;
  }
}
