import { httpClient } from '../../shared/api/http-client';
import type { PagedResult } from '../../shared/types/api.types';
import type {
  AdjustStockRequest,
  CreateProductRequest,
  ProductDto,
  ProductListParams,
  UpdateProductRequest,
} from './types';

export async function listProducts(
  params: ProductListParams = {},
): Promise<PagedResult<ProductDto>> {
  const { search = '', onlyActive = false, page = 1, pageSize = 10 } = params;
  const response = await httpClient.get<PagedResult<ProductDto>>('/products', {
    params: {
      search: search.trim(),
      onlyActive,
      page,
      pageSize,
    },
  });
  return response.data;
}

export async function createProduct(payload: CreateProductRequest): Promise<ProductDto> {
  const response = await httpClient.post<ProductDto>('/products', payload);
  return response.data;
}

export async function updateProduct(
  id: string,
  payload: UpdateProductRequest,
): Promise<ProductDto> {
  const response = await httpClient.put<ProductDto>(`/products/${id}`, payload);
  return response.data;
}

export async function deleteProduct(id: string): Promise<void> {
  await httpClient.delete(`/products/${id}`);
}

export async function adjustProductStock(
  id: string,
  payload: AdjustStockRequest,
): Promise<ProductDto> {
  const response = await httpClient.post<ProductDto>(`/products/${id}/stock-adjustments`, payload);
  return response.data;
}
