import { expect, test } from '@playwright/test';
import crypto from 'node:crypto';

const apiBaseUrl = process.env.E2E_API_URL ?? 'http://localhost:5000';
const orderQuantity = 2;

interface AuthTokenResponse {
  accessToken: string;
}

interface SnapshotCustomer {
  id: string;
  name: string;
}

interface SnapshotProduct {
  id: string;
  name: string;
  sku: string;
  stockQty: number;
  isActive: boolean;
}

interface CatalogSnapshotResponse {
  customers: SnapshotCustomer[];
  products: SnapshotProduct[];
}

interface OrderResponse {
  id: string;
  number: number;
  total: number;
  status: string;
}

interface DashboardSummaryResponse {
  totalSales: number;
  orderCount: number;
}

interface ProductResponse {
  id: string;
  stockQty: number;
}

function getLast30DaysRangeUtc(): { from: string; to: string } {
  const now = new Date();
  const endUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const startUtc = endUtc - 29 * 86_400_000;

  return {
    from: new Date(startUtc).toISOString().slice(0, 10),
    to: new Date(endUtc).toISOString().slice(0, 10),
  };
}

function formatCurrencyBRL(value: number): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(value);
}

test('admin approves pending order, updates dashboard sales, and deducts product stock', async ({
  page,
  request,
}) => {
  // Step 1: API setup (Seller creates a fresh Pending order; Admin records baseline dashboard summary)
  const sellerLoginRes = await request.post(`${apiBaseUrl}/api/auth/login`, {
    data: {
      email: 'seller@rotasync.dev',
      password: 'Seller@123',
    },
  });
  expect(sellerLoginRes.ok()).toBeTruthy();
  const { accessToken: sellerToken } = (await sellerLoginRes.json()) as AuthTokenResponse;

  const snapshotRes = await request.get(`${apiBaseUrl}/api/sync/snapshot`, {
    headers: { Authorization: `Bearer ${sellerToken}` },
  });
  expect(snapshotRes.ok()).toBeTruthy();
  const snapshot = (await snapshotRes.json()) as CatalogSnapshotResponse;

  const customer = snapshot.customers[0];
  const product = snapshot.products.find((item) => item.isActive && item.stockQty >= 5);

  expect(customer, 'Expected at least one customer in catalog snapshot').toBeDefined();
  expect(
    product,
    'Expected at least one active product with stockQty >= 5 in catalog snapshot',
  ).toBeDefined();

  const initialStockQty = product!.stockQty;

  const createOrderRes = await request.post(`${apiBaseUrl}/api/orders`, {
    headers: { Authorization: `Bearer ${sellerToken}` },
    data: {
      clientRequestId: crypto.randomUUID(),
      customerId: customer.id,
      createdAtDevice: new Date().toISOString(),
      notes: 'Playwright E2E repeatable approval test',
      items: [
        {
          productId: product!.id,
          quantity: orderQuantity,
        },
      ],
    },
  });
  expect(createOrderRes.status()).toBe(201);
  const order = (await createOrderRes.json()) as OrderResponse;

  const adminLoginRes = await request.post(`${apiBaseUrl}/api/auth/login`, {
    data: {
      email: 'admin@rotasync.dev',
      password: 'Admin@123',
    },
  });
  expect(adminLoginRes.ok()).toBeTruthy();
  const { accessToken: adminToken } = (await adminLoginRes.json()) as AuthTokenResponse;

  const { from, to } = getLast30DaysRangeUtc();
  const summaryBeforeRes = await request.get(
    `${apiBaseUrl}/api/dashboard/summary?from=${from}&to=${to}`,
    {
      headers: { Authorization: `Bearer ${adminToken}` },
    },
  );
  expect(summaryBeforeRes.ok()).toBeTruthy();
  const summaryBefore = (await summaryBeforeRes.json()) as DashboardSummaryResponse;
  const beforeTotalSales = summaryBefore.totalSales;
  const beforeOrderCount = summaryBefore.orderCount;

  // Step 2: Browser UI (Login as Admin, approve order, verify dashboard KPIs)
  await page.goto('/login');
  await page.getByRole('button', { name: 'Preencher Admin de teste' }).click();
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).not.toHaveURL(/\/login/);

  await page.goto(`/orders/${order.id}`);
  await expect(page.getByText('Pendente', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Aprovar' }).click();
  await page.getByRole('button', { name: 'Confirmar aprovação' }).click();
  await expect(page.getByText('Aprovado', { exact: true })).toBeVisible();

  const expectedTotalSales = formatCurrencyBRL(beforeTotalSales + order.total);
  const expectedOrderCount = String(beforeOrderCount + 1);

  await page.goto('/dashboard');
  const kpiSection = page.getByRole('region', { name: 'Indicadores principais' });
  await expect(kpiSection).toBeVisible();

  const totalSalesCard = kpiSection.getByText('Total vendido', { exact: true }).locator('..');
  await expect(totalSalesCard).toContainText(expectedTotalSales);

  const orderCountCard = kpiSection.getByText('Pedidos', { exact: true }).locator('..');
  await expect(orderCountCard).toContainText(expectedOrderCount);

  // Step 3: API assertion (verify exact stock deduction)
  const productAfterRes = await request.get(`${apiBaseUrl}/api/products/${product!.id}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  expect(productAfterRes.ok()).toBeTruthy();
  const productAfter = (await productAfterRes.json()) as ProductResponse;
  expect(productAfter.stockQty).toBe(initialStockQty - orderQuantity);
});
