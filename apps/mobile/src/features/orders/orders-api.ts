import { httpClient } from '@/core/api/http-client';
import type { ServerOrderDto, ServerPagedOrdersResponse } from '@/features/orders/types';

export interface SubmitOrderPayload {
  clientRequestId: string;
  customerId: string;
  createdAtDevice: string;
  notes?: string | null;
  items: Array<{ productId: string; quantity: number }>;
}

export interface SubmitOrderResult {
  status: number;
  order: ServerOrderDto;
}

export async function submitOrder(payload: SubmitOrderPayload): Promise<SubmitOrderResult> {
  const response = await httpClient.post<ServerOrderDto>('/orders', payload);
  return {
    status: response.status,
    order: response.data,
  };
}

export async function fetchSellerOrders(
  page = 1,
  pageSize = 100
): Promise<ServerPagedOrdersResponse> {
  const response = await httpClient.get<ServerPagedOrdersResponse>('/orders', {
    params: { page, pageSize },
  });
  return response.data;
}
