import type { ISqliteDatabase, SqlBindParams } from '@/core/database/types';
import { generateUuidV4 } from '@/shared/utils/generate-uuid';

import type {
  CreateLocalOrderInput,
  LocalOrder,
  LocalOrderItem,
  OrderFilter,
  OrderItemDraftInput,
  OrderServerStatus,
  OrderSyncStatus,
  ServerOrderDto,
  UpdateFailedOrderInput,
} from './types';
import { calculateItemTotal, calculateOrderTotal } from './utils/calculate-order-total';

const MAX_NOTES_LENGTH = 500;

interface OrderRow {
  id: string;
  client_request_id: string;
  owner_user_id: string | null;
  server_id: string | null;
  server_number: number | null;
  customer_id: string;
  customer_name: string;
  notes: string | null;
  total: number;
  sync_status: OrderSyncStatus;
  server_status: OrderServerStatus | null;
  last_error: string | null;
  last_error_code: string | null;
  created_at_device: string;
  synced_at: string | null;
}

interface OrderItemRow {
  id: string;
  order_id: string;
  product_id: string;
  product_sku: string;
  product_name: string;
  quantity: number;
  unit_price_snapshot: number;
  total: number;
}

function mapOrderItemRow(row: OrderItemRow): LocalOrderItem {
  return {
    id: row.id,
    orderId: row.order_id,
    productId: row.product_id,
    productSku: row.product_sku ?? '',
    productName: row.product_name,
    quantity: row.quantity,
    unitPriceSnapshot: row.unit_price_snapshot,
    total: row.total,
  };
}

function mapOrderRow(row: OrderRow, items: LocalOrderItem[]): LocalOrder {
  return {
    id: row.id,
    clientRequestId: row.client_request_id,
    ownerUserId: row.owner_user_id ?? null,
    serverId: row.server_id ?? null,
    serverNumber: row.server_number ?? null,
    customerId: row.customer_id,
    customerName: row.customer_name,
    notes: row.notes ?? null,
    total: row.total,
    syncStatus: row.sync_status,
    serverStatus: row.server_status ?? null,
    lastError: row.last_error ?? null,
    lastErrorCode: row.last_error_code ?? null,
    createdAtDevice: row.created_at_device,
    syncedAt: row.synced_at ?? null,
    items,
  };
}

function validateOrderInput(input: {
  customerId: string;
  notes?: string | null;
  items: OrderItemDraftInput[];
}): string | null {
  if (!input.customerId || input.customerId.trim().length === 0) {
    throw new Error('Customer is required.');
  }

  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error('Order must contain at least one item.');
  }

  for (const item of input.items) {
    if (!Number.isFinite(item.quantity) || item.quantity < 1) {
      throw new Error('Item quantity must be at least 1.');
    }
  }

  const normalizedNotes = input.notes != null ? input.notes.trim() : null;
  if (normalizedNotes !== null && normalizedNotes.length > MAX_NOTES_LENGTH) {
    throw new Error(`Notes must be at most ${MAX_NOTES_LENGTH} characters.`);
  }

  return normalizedNotes && normalizedNotes.length > 0 ? normalizedNotes : null;
}

const ORDER_SELECT_COLUMNS = `
  id,
  client_request_id,
  owner_user_id,
  server_id,
  server_number,
  customer_id,
  customer_name,
  notes,
  total,
  sync_status,
  server_status,
  last_error,
  last_error_code,
  created_at_device,
  synced_at
`;

const ORDER_ITEM_SELECT_COLUMNS = `
  id,
  order_id,
  product_id,
  product_sku,
  product_name,
  quantity,
  unit_price_snapshot,
  total
`;

export class OrderRepository {
  constructor(private readonly db: ISqliteDatabase) {}

  async createLocalOrder(input: CreateLocalOrderInput): Promise<LocalOrder> {
    const notes = validateOrderInput(input);
    const id = generateUuidV4();
    const clientRequestId = input.clientRequestId ?? generateUuidV4();
    const createdAtDevice = input.createdAtDevice ?? new Date().toISOString();
    const total = calculateOrderTotal(input.items);

    const items: LocalOrderItem[] = input.items.map((item) => ({
      id: generateUuidV4(),
      orderId: id,
      productId: item.productId,
      productSku: item.productSku,
      productName: item.productName,
      quantity: item.quantity,
      unitPriceSnapshot: item.unitPriceSnapshot,
      total: calculateItemTotal(item.unitPriceSnapshot, item.quantity),
    }));

    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync(
        `INSERT INTO orders (
          id,
          client_request_id,
          owner_user_id,
          server_id,
          server_number,
          customer_id,
          customer_name,
          notes,
          total,
          sync_status,
          server_status,
          last_error,
          last_error_code,
          created_at_device,
          synced_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          clientRequestId,
          input.ownerUserId,
          null,
          null,
          input.customerId,
          input.customerName,
          notes,
          total,
          'pending',
          null,
          null,
          null,
          createdAtDevice,
          null,
        ]
      );

      for (const item of items) {
        await this.db.runAsync(
          `INSERT INTO order_items (
            id,
            order_id,
            product_id,
            product_sku,
            product_name,
            quantity,
            unit_price_snapshot,
            total
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            item.id,
            item.orderId,
            item.productId,
            item.productSku,
            item.productName,
            item.quantity,
            item.unitPriceSnapshot,
            item.total,
          ]
        );
      }
    });

    return {
      id,
      clientRequestId,
      ownerUserId: input.ownerUserId,
      serverId: null,
      serverNumber: null,
      customerId: input.customerId,
      customerName: input.customerName,
      notes,
      total,
      syncStatus: 'pending',
      serverStatus: null,
      lastError: null,
      lastErrorCode: null,
      createdAtDevice,
      syncedAt: null,
      items,
    };
  }

  async updateFailedOrder(orderId: string, input: UpdateFailedOrderInput): Promise<LocalOrder> {
    const notes = validateOrderInput(input);
    const existing = await this.db.getFirstAsync<OrderRow>(
      `SELECT ${ORDER_SELECT_COLUMNS} FROM orders WHERE id = ?`,
      [orderId]
    );

    if (!existing) {
      throw new Error(`Order "${orderId}" not found.`);
    }

    if (existing.sync_status !== 'failed') {
      throw new Error(`Only failed orders can be updated (current status: ${existing.sync_status}).`);
    }

    if (existing.last_error_code === 'ORDER_DELETED') {
      throw new Error('Deleted orders cannot be edited.');
    }

    const total = calculateOrderTotal(input.items);
    const items: LocalOrderItem[] = input.items.map((item) => ({
      id: generateUuidV4(),
      orderId,
      productId: item.productId,
      productSku: item.productSku,
      productName: item.productName,
      quantity: item.quantity,
      unitPriceSnapshot: item.unitPriceSnapshot,
      total: calculateItemTotal(item.unitPriceSnapshot, item.quantity),
    }));

    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync(`DELETE FROM order_items WHERE order_id = ?`, [orderId]);

      for (const item of items) {
        await this.db.runAsync(
          `INSERT INTO order_items (
            id,
            order_id,
            product_id,
            product_sku,
            product_name,
            quantity,
            unit_price_snapshot,
            total
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            item.id,
            item.orderId,
            item.productId,
            item.productSku,
            item.productName,
            item.quantity,
            item.unitPriceSnapshot,
            item.total,
          ]
        );
      }

      await this.db.runAsync(
        `UPDATE orders
         SET customer_id = ?,
             customer_name = ?,
             notes = ?,
             total = ?,
             sync_status = 'pending',
             last_error = NULL,
             last_error_code = NULL
         WHERE id = ?`,
        [input.customerId, input.customerName, notes, total, orderId]
      );
    });

    return {
      id: existing.id,
      clientRequestId: existing.client_request_id,
      ownerUserId: existing.owner_user_id ?? null,
      serverId: existing.server_id ?? null,
      serverNumber: existing.server_number ?? null,
      customerId: input.customerId,
      customerName: input.customerName,
      notes,
      total,
      syncStatus: 'pending',
      serverStatus: existing.server_status ?? null,
      lastError: null,
      lastErrorCode: null,
      createdAtDevice: existing.created_at_device,
      syncedAt: existing.synced_at ?? null,
      items,
    };
  }

  async findById(orderId: string): Promise<LocalOrder | null> {
    const row = await this.db.getFirstAsync<OrderRow>(
      `SELECT ${ORDER_SELECT_COLUMNS} FROM orders WHERE id = ?`,
      [orderId]
    );

    if (!row) {
      return null;
    }

    const itemRows = await this.db.getAllAsync<OrderItemRow>(
      `SELECT ${ORDER_ITEM_SELECT_COLUMNS} FROM order_items WHERE order_id = ?`,
      [orderId]
    );

    return mapOrderRow(row, itemRows.map(mapOrderItemRow));
  }

  async findAll(filter: OrderFilter = {}): Promise<LocalOrder[]> {
    const conditions: string[] = [];
    const params: SqlBindParams = [];

    if (filter.ownerUserId !== undefined && filter.ownerUserId !== null) {
      conditions.push(`owner_user_id = ?`);
      params.push(filter.ownerUserId);
    }

    if (filter.syncStatus && filter.syncStatus !== 'all') {
      conditions.push(`sync_status = ?`);
      params.push(filter.syncStatus);
    }

    if (filter.serverStatus && filter.serverStatus !== 'all') {
      conditions.push(`server_status = ?`);
      params.push(filter.serverStatus);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = await this.db.getAllAsync<OrderRow>(
      `SELECT ${ORDER_SELECT_COLUMNS}
       FROM orders
       ${whereClause}
       ORDER BY created_at_device DESC`,
      params
    );

    return this.attachItems(rows);
  }

  async findPendingInOrder(ownerUserId: string): Promise<LocalOrder[]> {
    const rows = await this.db.getAllAsync<OrderRow>(
      `SELECT ${ORDER_SELECT_COLUMNS}
       FROM orders
       WHERE sync_status = 'pending'
         AND owner_user_id = ?
       ORDER BY created_at_device ASC, rowid ASC`,
      [ownerUserId]
    );

    return this.attachItems(rows);
  }

  async markAsSynced(orderId: string, serverOrder: ServerOrderDto): Promise<void> {
    await this.db.runAsync(
      `UPDATE orders
       SET sync_status = 'synced',
           server_id = ?,
           server_number = ?,
           server_status = ?,
           total = ?,
           synced_at = ?,
           last_error = NULL,
           last_error_code = NULL
       WHERE id = ?`,
      [
        serverOrder.id,
        serverOrder.number,
        serverOrder.status,
        serverOrder.total,
        serverOrder.syncedAt,
        orderId,
      ]
    );
  }

  async markAsFailed(
    orderId: string,
    errorMessage: string,
    errorCode?: string | null
  ): Promise<void> {
    await this.db.runAsync(
      `UPDATE orders
       SET sync_status = 'failed',
           last_error = ?,
           last_error_code = ?
       WHERE id = ?`,
      [errorMessage, errorCode ?? null, orderId]
    );
  }

  async upsertServerOrders(ownerUserId: string, serverOrders: ServerOrderDto[]): Promise<void> {
    if (serverOrders.length === 0) {
      return;
    }

    await this.db.withTransactionAsync(async () => {
      for (const serverOrder of serverOrders) {
        const existing = await this.db.getFirstAsync<{ id: string; sync_status: OrderSyncStatus }>(
          `SELECT id, sync_status
           FROM orders
           WHERE server_id = ? OR client_request_id = ?
           LIMIT 1`,
          [serverOrder.id, serverOrder.clientRequestId]
        );

        if (existing) {
          if (existing.sync_status === 'pending' || existing.sync_status === 'failed') {
            continue;
          }

          await this.db.runAsync(
            `UPDATE orders
             SET server_number = ?,
                 server_status = ?,
                 total = ?,
                 synced_at = ?,
                 customer_name = ?
             WHERE id = ?`,
            [
              serverOrder.number,
              serverOrder.status,
              serverOrder.total,
              serverOrder.syncedAt,
              serverOrder.customerName,
              existing.id,
            ]
          );
          continue;
        }

        const localOrderId = serverOrder.id;
        await this.db.runAsync(
          `INSERT INTO orders (
            id,
            client_request_id,
            owner_user_id,
            server_id,
            server_number,
            customer_id,
            customer_name,
            notes,
            total,
            sync_status,
            server_status,
            last_error,
            last_error_code,
            created_at_device,
            synced_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'synced', ?, NULL, NULL, ?, ?)`,
          [
            localOrderId,
            serverOrder.clientRequestId,
            ownerUserId,
            serverOrder.id,
            serverOrder.number,
            serverOrder.customerId,
            serverOrder.customerName,
            serverOrder.notes ?? null,
            serverOrder.total,
            serverOrder.status,
            serverOrder.createdAtDevice,
            serverOrder.syncedAt,
          ]
        );

        for (const item of serverOrder.items) {
          await this.db.runAsync(
            `INSERT INTO order_items (
              id,
              order_id,
              product_id,
              product_sku,
              product_name,
              quantity,
              unit_price_snapshot,
              total
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              item.id,
              localOrderId,
              item.productId,
              item.productSku,
              item.productName,
              item.quantity,
              item.unitPrice,
              item.total,
            ]
          );
        }
      }
    });
  }

  private async attachItems(rows: OrderRow[]): Promise<LocalOrder[]> {
    if (rows.length === 0) {
      return [];
    }

    const placeholders = rows.map(() => '?').join(', ');
    const itemRows = await this.db.getAllAsync<OrderItemRow>(
      `SELECT ${ORDER_ITEM_SELECT_COLUMNS}
       FROM order_items
       WHERE order_id IN (${placeholders})`,
      rows.map((row) => row.id)
    );

    const itemsByOrderId = new Map<string, LocalOrderItem[]>();
    for (const itemRow of itemRows) {
      const mapped = mapOrderItemRow(itemRow);
      const list = itemsByOrderId.get(mapped.orderId) ?? [];
      list.push(mapped);
      itemsByOrderId.set(mapped.orderId, list);
    }

    return rows.map((row) => mapOrderRow(row, itemsByOrderId.get(row.id) ?? []));
  }
}
