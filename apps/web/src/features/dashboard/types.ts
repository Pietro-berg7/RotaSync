export type DashboardPeriodPreset = '7d' | '30d' | 'custom';

export interface TopProductDto {
  productId: string;
  sku: string;
  name: string;
  quantitySold: number;
  totalAmount: number;
}

export interface SalesByDayDto {
  date: string;
  totalSales: number;
  orderCount: number;
}

export interface DashboardSummaryDto {
  totalSales: number;
  orderCount: number;
  averageTicket: number;
  topProducts: TopProductDto[];
  salesByDay: SalesByDayDto[];
}
