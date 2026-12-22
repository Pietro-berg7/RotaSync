export type OrderStatus = 'Pending' | 'Approved' | 'Invoiced' | 'Canceled';

export type OrderAction = 'approve' | 'invoice' | 'cancel';

export interface OrderItemDto {
  id: string;
  productId: string;
  productSku: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  total: number;
}

export interface OrderDto {
  id: string;
  number: number;
  clientRequestId: string;
  customerId: string;
  customerName: string;
  sellerId: string;
  sellerName: string;
  status: OrderStatus;
  notes: string | null;
  total: number;
  createdAtDevice: string;
  syncedAt: string;
  createdAt: string;
  version: number;
  items: OrderItemDto[];
}

export interface ListOrdersParams {
  status?: OrderStatus;
  from?: string;
  to?: string;
  sellerId?: string;
  page?: number;
  pageSize?: number;
}

export interface CreateOrderItemPayload {
  productId: string;
  quantity: number;
}

export interface CreateOrderPayload {
  clientRequestId: string;
  customerId: string;
  createdAtDevice: string;
  notes?: string | null;
  items: CreateOrderItemPayload[];
}

export interface UpdateOrderPayload {
  customerId: string;
  version: number;
  notes?: string | null;
  items: CreateOrderItemPayload[];
}
