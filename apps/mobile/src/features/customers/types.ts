export interface LocalCustomer {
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
