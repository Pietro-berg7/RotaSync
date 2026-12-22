import type { ISqliteDatabase } from '@/core/database/types';
import { getSessionEpoch } from '@/features/auth/session-epoch';
import { OrderRepository } from '@/features/orders/order-repository';
import { fetchSellerOrders } from '@/features/orders/orders-api';
import type { ServerOrderDto, ServerPagedOrdersResponse } from '@/features/orders/types';

export interface OrderStatusSyncServiceOptions {
  db: ISqliteDatabase;
  fetchOrders?: (page: number, pageSize: number) => Promise<ServerPagedOrdersResponse>;
  getSessionEpoch?: () => number;
}

const DEFAULT_PAGE_SIZE = 100;

export class OrderStatusSyncService {
  private readonly orderRepository: OrderRepository;
  private readonly fetchOrders: (page: number, pageSize: number) => Promise<ServerPagedOrdersResponse>;
  private readonly getSessionEpoch: () => number;

  constructor(options: OrderStatusSyncServiceOptions) {
    this.orderRepository = new OrderRepository(options.db);
    this.fetchOrders = options.fetchOrders ?? fetchSellerOrders;
    this.getSessionEpoch = options.getSessionEpoch ?? getSessionEpoch;
  }

  async syncServerOrders(ownerUserId: string): Promise<number> {
    const startEpoch = this.getSessionEpoch();
    const allOrders: ServerOrderDto[] = [];
    let page = 1;

    while (true) {
      const response = await this.fetchOrders(page, DEFAULT_PAGE_SIZE);
      if (this.getSessionEpoch() !== startEpoch) {
        return 0;
      }
      const items = Array.isArray(response.items) ? response.items : [];
      allOrders.push(...items);

      if (allOrders.length >= response.totalCount || items.length < DEFAULT_PAGE_SIZE) {
        break;
      }

      page += 1;
    }

    if (this.getSessionEpoch() !== startEpoch) {
      return 0;
    }

    await this.orderRepository.upsertServerOrders(ownerUserId, allOrders);
    return allOrders.length;
  }
}
