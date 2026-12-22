import { runMigrations } from '@/core/database/migrations';
import { CustomerRepository } from '@/features/customers/customer-repository';
import { ProductRepository } from '@/features/products/product-repository';

import {
  createInMemorySqliteDatabase,
  type InMemorySqliteDatabase,
} from './in-memory-sqlite';

const NOW = '2026-12-22T15:00:00.000Z';

describe('CustomerRepository and ProductRepository (offline SQLite)', () => {
  let db: InMemorySqliteDatabase;
  let fetchSpy: jest.SpyInstance;

  beforeEach(async () => {
    db = await createInMemorySqliteDatabase();
    await runMigrations(db);

    if (typeof globalThis.fetch === 'function') {
      fetchSpy = jest.spyOn(globalThis, 'fetch').mockImplementation(() => {
        throw new Error('Unexpected HTTP call from local repository');
      });
    } else {
      fetchSpy = jest.fn(() => {
        throw new Error('Unexpected HTTP call from local repository');
      });
      (globalThis as unknown as { fetch: typeof fetch }).fetch = fetchSpy as unknown as typeof fetch;
    }

    await db.runAsync(
      `INSERT INTO customers (id, name, document, email, phone, city, state, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'c-1',
        'Supermercado Sol',
        '12.345.678/0001-90',
        'sol@mercado.com',
        '11999991111',
        'São Paulo',
        'SP',
        NOW,
        NOW,
      ]
    );
    await db.runAsync(
      `INSERT INTO customers (id, name, document, email, phone, city, state, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'c-2',
        'Padaria Lua',
        '98765432000110',
        null,
        null,
        'Campinas',
        'SP',
        NOW,
        NOW,
      ]
    );

    await db.runAsync(
      `INSERT INTO products (id, sku, name, price, stock_qty, is_active, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['p-1', 'CAF-500', 'Café Especial 500g', 32.5, 40, 1, 2, NOW, NOW]
    );
    await db.runAsync(
      `INSERT INTO products (id, sku, name, price, stock_qty, is_active, version, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ['p-2', 'ACU-001', 'Açúcar Cristal 1kg', 6.25, 0, 0, 1, NOW, NOW]
    );
  });

  afterEach(() => {
    fetchSpy?.mockRestore();
    db?.close();
  });

  it('lists and searches customers by name, document, and city with zero HTTP calls', async () => {
    const repo = new CustomerRepository(db);

    const all = await repo.findAll();
    expect(all.map((c) => c.id)).toEqual(['c-2', 'c-1']);
    expect(all[1]).toEqual({
      id: 'c-1',
      name: 'Supermercado Sol',
      document: '12.345.678/0001-90',
      email: 'sol@mercado.com',
      phone: '11999991111',
      city: 'São Paulo',
      state: 'SP',
      createdAt: NOW,
      updatedAt: NOW,
    });
    expect(all[0].email).toBeNull();
    expect(all[0].phone).toBeNull();

    await expect(repo.count()).resolves.toBe(2);

    const byName = await repo.findAll('  supermercado  ');
    expect(byName.map((c) => c.id)).toEqual(['c-1']);

    const byFormattedDoc = await repo.findAll('12.345');
    expect(byFormattedDoc.map((c) => c.id)).toEqual(['c-1']);

    const byDigitsDoc = await repo.findAll('12345678');
    expect(byDigitsDoc.map((c) => c.id)).toEqual(['c-1']);

    const byRawDoc = await repo.findAll('987654');
    expect(byRawDoc.map((c) => c.id)).toEqual(['c-2']);

    const byCity = await repo.findAll('campinas');
    expect(byCity.map((c) => c.id)).toEqual(['c-2']);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('lists and searches products by name and SKU with zero HTTP calls', async () => {
    const repo = new ProductRepository(db);

    const all = await repo.findAll();
    expect(all).toEqual([
      {
        id: 'p-2',
        sku: 'ACU-001',
        name: 'Açúcar Cristal 1kg',
        price: 6.25,
        stockQty: 0,
        isActive: false,
        version: 1,
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: 'p-1',
        sku: 'CAF-500',
        name: 'Café Especial 500g',
        price: 32.5,
        stockQty: 40,
        isActive: true,
        version: 2,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ]);

    await expect(repo.count()).resolves.toBe(2);

    const byName = await repo.findAll('café');
    expect(byName.map((p) => p.id)).toEqual(['p-1']);

    const bySku = await repo.findAll('acu-001');
    expect(bySku.map((p) => p.id)).toEqual(['p-2']);

    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
