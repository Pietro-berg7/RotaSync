import { httpClient } from '../../shared/api/http-client';
import type { PagedResult } from '../../shared/types/api.types';
import type {
  CreateSellerPayload,
  SellerDto,
  SellerQuery,
  UpdateSellerPayload,
} from './types';

export async function listSellers(query: SellerQuery = {}): Promise<PagedResult<SellerDto>> {
  const { search = '', onlyActive, page = 1, pageSize = 10 } = query;
  const params: Record<string, string | number | boolean> = {
    page,
    pageSize,
  };
  const trimmedSearch = search.trim();
  if (trimmedSearch) {
    params.search = trimmedSearch;
  }
  if (onlyActive !== undefined) {
    params.onlyActive = onlyActive;
  }

  const response = await httpClient.get<PagedResult<SellerDto>>('/sellers', {
    params,
  });
  return response.data;
}

export async function createSeller(payload: CreateSellerPayload): Promise<SellerDto> {
  const response = await httpClient.post<SellerDto>('/sellers', payload);
  return response.data;
}

export async function updateSeller(
  id: string,
  payload: UpdateSellerPayload,
): Promise<SellerDto> {
  const response = await httpClient.put<SellerDto>(`/sellers/${id}`, payload);
  return response.data;
}

export async function deleteSeller(id: string): Promise<void> {
  await httpClient.delete(`/sellers/${id}`);
}
