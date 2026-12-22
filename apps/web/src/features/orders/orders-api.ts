import { httpClient } from '../../shared/api/http-client';
import type { PagedResult } from '../../shared/types/api.types';
import type {
  CreateOrderPayload,
  ListOrdersParams,
  OrderDto,
  UpdateOrderPayload,
} from './types';

export async function listOrders(params: ListOrdersParams = {}): Promise<PagedResult<OrderDto>> {
  const { status, from, to, sellerId, page = 1, pageSize = 10 } = params;

  const queryParams: Record<string, string | number> = {
    page,
    pageSize,
  };

  if (status) {
    queryParams.status = status;
  }
  if (from) {
    queryParams.from = from;
  }
  if (to) {
    queryParams.to = to;
  }
  if (sellerId) {
    queryParams.sellerId = sellerId;
  }

  const response = await httpClient.get<PagedResult<OrderDto>>('/orders', {
    params: queryParams,
  });
  return response.data;
}

export async function getOrderById(id: string): Promise<OrderDto> {
  const response = await httpClient.get<OrderDto>(`/orders/${id}`);
  return response.data;
}

export async function approveOrder(id: string, version: number): Promise<OrderDto> {
  const response = await httpClient.post<OrderDto>(`/orders/${id}/approve`, { version });
  return response.data;
}

export async function invoiceOrder(id: string, version: number): Promise<OrderDto> {
  const response = await httpClient.post<OrderDto>(`/orders/${id}/invoice`, { version });
  return response.data;
}

export async function cancelOrder(id: string, version: number): Promise<OrderDto> {
  const response = await httpClient.post<OrderDto>(`/orders/${id}/cancel`, { version });
  return response.data;
}

export async function createOrder(payload: CreateOrderPayload): Promise<OrderDto> {
  const response = await httpClient.post<OrderDto>('/orders', payload);
  return response.data;
}

export async function updateOrder(id: string, payload: UpdateOrderPayload): Promise<OrderDto> {
  const response = await httpClient.put<OrderDto>(`/orders/${id}`, payload);
  return response.data;
}

export async function deleteOrder(id: string, version: number): Promise<void> {
  await httpClient.delete(`/orders/${id}`, { params: { version } });
}
