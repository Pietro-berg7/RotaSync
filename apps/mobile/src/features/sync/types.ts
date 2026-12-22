export interface SnapshotCustomerDto {
  id: string;
  name: string;
  document: string;
  email?: string | null;
  phone?: string | null;
  city?: string | null;
  state?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SnapshotProductDto {
  id: string;
  sku: string;
  name: string;
  price: number;
  stockQty: number;
  isActive: boolean;
  version?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CatalogSnapshotResponse {
  customers: SnapshotCustomerDto[];
  products: SnapshotProductDto[];
  serverTime: string;
}

export interface CatalogSyncResult {
  customersCount: number;
  productsCount: number;
  serverTime: string;
}
