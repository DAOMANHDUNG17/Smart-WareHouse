import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

const env = readFileSync(new URL('../../.env', import.meta.url), 'utf8');
const supabaseUrl = /^VITE_SUPABASE_URL=(.+)$/m.exec(env)?.[1]?.trim();
const storageKey = supabaseUrl && `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;
const id = 'f3a754fd-df1d-4d7f-8220-411f07415070';
const row = {
  transaction_id: id, product_id: 'SP013', product_name: 'Bút mực', product_unit_id: '30',
  unit_name: 'Hộp nhỏ', movement_type: 'IN', quantity_packages: 1, conversion_factor_snapshot: 24,
  quantity_base: '24', inventory_before: '24', inventory_after: '48',
  scan_code_snapshot: 'SW-SP013-BOX24', scan_point_id: 'SCAN-01', point_name: 'Cửa A',
  user_id: '1', display_name: 'ADMIN', created_at: '2026-11-09T22:03:59Z',
};

async function setup(page: import('@playwright/test').Page, role = 'ADMIN') {
  test.skip(!storageKey, 'Supabase URL required for local browser fixture');
  await page.addInitScript(({ key }) => localStorage.setItem(key, JSON.stringify({
    access_token: 'fixture-token', refresh_token: 'fixture-refresh', token_type: 'bearer',
    expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
    user: { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated',
      email: 'qa@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
  })), { key: storageKey! });
  await page.route('**/api/auth/me', route => route.fulfill({ json: { user_id: '1', username: 'qa', display_name: 'QA', role } }));
  await page.route('**/api/products', route => route.fulfill({ json: { data: [{ product_id: 'SP013', product_name: 'Bút mực', base_unit: 'Chiếc', is_active: true }], count: 1 } }));
  await page.route('**/api/product-units', route => route.fulfill({ json: { data: [{ product_unit_id: '30', product_id: 'SP013', product_name: 'Bút mực', unit_name: 'Hộp nhỏ', conversion_factor: 24, scan_code: 'SW-SP013-BOX24', is_base_unit: false }], count: 1 } }));
  await page.route('**/api/scan-points/my', route => route.fulfill({ json: { data: [{ scan_point_id: 'SCAN-01', point_name: 'Cửa A', is_active: true }], count: 1 } }));
  let stock = '48'; let inventoryReads = 0; let productTotal = 2; let exactTotal = 1;
  let currentRow = { ...row };
  await page.route('**/api/inventory', route => {
    inventoryReads++;
    return route.fulfill({ json: { data: [{ product_id: 'SP013', product_name: 'Bút mực', base_unit: 'Chiếc', is_active: true, quantity_base: stock }], count: 1 } });
  });
  await page.route('**/api/transactions**', route => {
    const query = new URL(route.request().url()).searchParams;
    const exact = query.has('transactionId');
    return route.fulfill({ json: { data: exact && exactTotal === 0 ? [] : [currentRow], count: exact ? exactTotal : productTotal,
      pagination: { page: 1, limit: 1, total: exact ? exactTotal : productTotal, totalPages: exact ? exactTotal : productTotal } } });
  });
  return { setStock: (value: string) => { stock = value; }, setTotal: (value: number) => { productTotal = value; },
    setExact: (value: number) => { exactTotal = value; }, setRow: (value: typeof row) => { currentRow = value; },
    inventoryReads: () => inventoryReads };
}

for (const role of ['ADMIN', 'STAFF']) {
  test(`${role} sees only the IN and OUT tabs, and an old ?tab=kt2 link opens IN`, async ({ page }) => {
    await setup(page, role);
    await page.goto('/stock-movement?tab=kt2');
    await expect(page.getByRole('heading', { name: 'Nhập kho bằng mã quét' })).toBeVisible();
    await expect(page.getByRole('tab')).toHaveText(['Nhập kho', 'Xuất kho']);
    await expect(page.getByText(/KT2/)).toHaveCount(0);
  });
}
