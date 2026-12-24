import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import type { WebSocketRoute } from '@playwright/test';

const env = readFileSync(new URL('../../.env', import.meta.url), 'utf8');
const supabaseUrl = /^VITE_SUPABASE_URL=(.+)$/m.exec(env)?.[1]?.trim();
const storageKey = supabaseUrl && `sb-${new URL(supabaseUrl).hostname.split('.')[0]}-auth-token`;

test('A change announced over the socket updates the page without a reload or a loading flash', async ({ page }) => {
  test.skip(!storageKey, 'Supabase URL required for isolated browser session');
  await page.addInitScript(({ key }) => {
    localStorage.setItem(key, JSON.stringify({ access_token: 'fixture-token', refresh_token: 'fixture-refresh', token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'qa@example.test', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' } }));
  }, { key: storageKey! });
  let role = 'STAFF', stock = '48', reads = 0, failing = false;
  await page.route('**/api/auth/me', route => route.fulfill({ json: { user_id: '1', username: 'qa', display_name: 'QA', role } }));
  await page.route('**/api/scan-points/my', route => route.fulfill({ json: { data: [{ scan_point_id: 'SCAN-01', point_name: 'Quầy 1', is_active: true }], count: 1 } }));
  await page.route('**/api/inventory', route => {
    reads++;
    return failing ? route.abort() : route.fulfill({ json: { data: [{ product_id: 'SP001', product_name: 'Bút bi', base_unit: 'Cây', is_active: true, quantity_base: stock, updated_at: '2026-12-25T00:00:00Z' }], count: 1 } });
  });
  // The smallest Socket.IO server that can greet a client and push one event.
  let server: WebSocketRoute | undefined, token: unknown;
  await page.routeWebSocket(/\/api\/realtime\//, socket => {
    socket.send(`0${JSON.stringify({ sid: 'engine', upgrades: [], pingInterval: 25000, pingTimeout: 20000, maxPayload: 1000000 })}`);
    socket.onMessage(message => {
      if (!String(message).startsWith('40')) return;
      token = JSON.parse(String(message).slice(2)).token;
      socket.send('40{"sid":"socket"}');
      server = socket;
    });
  });
  const push = (...event: unknown[]) => server!.send(`42${JSON.stringify(event)}`);

  await page.goto('/inventory');
  const row = page.getByRole('row', { name: /Bút bi/ });
  await expect(row).toContainText('48');
  await expect.poll(() => token).toBe('fixture-token');
  await expect.poll(() => !!server).toBe(true);

  const before = reads;
  push('changed', ['users']);
  await page.waitForTimeout(600);
  expect(reads).toBe(before);

  await page.evaluate(() => {
    const seen = window as unknown as { emptied?: boolean };
    new MutationObserver(() => { if (!document.body.textContent?.includes('Bút bi')) seen.emptied = true; }).observe(document.body, { childList: true, subtree: true });
  });
  stock = '72';
  push('changed', ['stock']);
  await expect(row).toContainText('72');
  expect(await page.evaluate(() => (window as unknown as { emptied?: boolean }).emptied)).toBeUndefined();

  failing = true;
  push('changed', ['stock']);
  await expect.poll(() => reads).toBe(before + 2);
  await expect(row).toContainText('72');

  await expect(page.getByRole('menuitem', { name: 'Quản lý người dùng' })).toHaveCount(0);
  role = 'ADMIN';
  push('session');
  await expect(page.getByRole('menuitem', { name: 'Quản lý người dùng' })).toBeVisible();
});
