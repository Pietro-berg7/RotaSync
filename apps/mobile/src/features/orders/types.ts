export type OrderSyncStatus = 'pending' | 'synced' | 'failed';

export type OrderServerStatus = 'Pending' | 'Approved' | 'Invoiced' | 'Canceled';

export interface LocalOrderItem {
  id: string;
  orderId: string;
  productId: string;
  productSku: string;
  productName: string;
  quantity: number;
  unitPriceSnapshot: number;
  total: number;
}

export interface LocalOrder {
  id: string;
  clientRequestId: string;
  ownerUserId: string | null;
  serverId: string | null;
  serverNumber: number | null;
  customerId: string;
  customerName: string;
  notes: string | null;
  total: number;
  syncStatus: OrderSyncStatus;
  serverStatus: OrderServerStatus | null;
  lastError: string | null;
  lastErrorCode: string | null;
  createdAtDevice: string;
  syncedAt: string | null;
  items: LocalOrderItem[];
}

export interface OrderItemDraftInput {
  productId: string;
  productSku: string;
  productName: string;
  quantity: number;
  unitPriceSnapshot: number;
}

export interface CreateLocalOrderInput {
  ownerUserId: string;
  customerId: string;
  customerName: string;
  notes?: string | null;
  items: OrderItemDraftInput[];
  clientRequestId?: string;
  createdAtDevice?: string;
}

export interface UpdateFailedOrderInput {
  customerId: string;
  customerName: string;
  notes?: string | null;
  items: OrderItemDraftInput[];
}

export interface OrderFilter {
  ownerUserId?: string | null;
  syncStatus?: OrderSyncStatus | 'all';
  serverStatus?: OrderServerStatus | 'all';
}

export interface ServerOrderItemDto {
  id: string;
  productId: string;
  productSku: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface ServerOrderDto {
  id: string;
  number: number;
  clientRequestId: string;
  customerId: string;
  customerName: string;
  sellerId: string;
  sellerName: string;
  status: OrderServerStatus;
  notes: string | null;
  total: number;
  createdAtDevice: string;
  syncedAt: string;
  version: number;
  items: ServerOrderItemDto[];
}

export interface ServerPagedOrdersResponse {
  items: ServerOrderDto[];
  page: number;
  pageSize: number;
  totalCount: number;
}
