export interface CustomerDto {
  id: string;
  name: string;
  document: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CustomerListParams {
  search?: string;
  page?: number;
  pageSize?: number;
}

export interface CreateCustomerRequest {
  name: string;
  document: string;
  email?: string | null;
  phone?: string | null;
  city?: string | null;
  state?: string | null;
}

export interface UpdateCustomerRequest {
  name: string;
  document: string;
  email?: string | null;
  phone?: string | null;
  city?: string | null;
  state?: string | null;
}
