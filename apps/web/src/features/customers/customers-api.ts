import { httpClient } from '../../shared/api/http-client';
import type { PagedResult } from '../../shared/types/api.types';
import type {
  CreateCustomerRequest,
  CustomerDto,
  CustomerListParams,
  UpdateCustomerRequest,
} from './types';

export async function listCustomers(
  params: CustomerListParams = {},
): Promise<PagedResult<CustomerDto>> {
  const { search = '', page = 1, pageSize = 10 } = params;
  const response = await httpClient.get<PagedResult<CustomerDto>>('/customers', {
    params: {
      search: search.trim(),
      page,
      pageSize,
    },
  });
  return response.data;
}

export async function createCustomer(payload: CreateCustomerRequest): Promise<CustomerDto> {
  const response = await httpClient.post<CustomerDto>('/customers', payload);
  return response.data;
}

export async function updateCustomer(
  id: string,
  payload: UpdateCustomerRequest,
): Promise<CustomerDto> {
  const response = await httpClient.put<CustomerDto>(`/customers/${id}`, payload);
  return response.data;
}

export async function deleteCustomer(id: string): Promise<void> {
  await httpClient.delete(`/customers/${id}`);
}
