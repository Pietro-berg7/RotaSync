export interface ProductDto {
  id: string;
  sku: string;
  name: string;
  price: number;
  stockQty: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface ProductListParams {
  search?: string;
  onlyActive?: boolean;
  page?: number;
  pageSize?: number;
}

export interface CreateProductRequest {
  sku: string;
  name: string;
  price: number;
  stockQty: number;
  isActive: boolean;
}

export interface UpdateProductRequest {
  sku: string;
  name: string;
  price: number;
  isActive: boolean;
  version: number;
}

export interface AdjustStockRequest {
  delta: number;
  reason: string;
  version: number;
}
