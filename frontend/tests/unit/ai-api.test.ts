import { afterEach, describe, expect, it, vi } from 'vitest';
import { alertSummary, getRestock, refreshInsight, updateRestock } from '../../src/lib/ai-api';
import type { AiAlert } from '../../src/lib/ai-api';
import { errorMessage } from '../../src/lib/format';
const { getSession } = vi.hoisted(() => ({ getSession: vi.fn() }));
vi.mock('../../src/lib/supabase', () => ({ supabase: { auth: { getSession } } }));
afterEach(() => { getSession.mockReset(); vi.unstubAllGlobals(); });

describe('AI client', () => {
  it('encodes the product and never sends a percentage or quantity', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'fixture-token' } }, error: null });
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(new Response('{}')));
    vi.stubGlobal('fetch', fetchMock);
    await getRestock(false); await updateRestock('A/4', true, { apply_advice: true });
    expect(fetchMock.mock.calls[0]![0]).toMatch(/\/ai\/restock\?exclude_suspects=false$/);
    expect(fetchMock.mock.calls[1]![0]).toMatch(/\/ai\/restock\/A%2F4\?exclude_suspects=true$/);
    expect(JSON.parse(fetchMock.mock.calls[1]![1].body)).toEqual({ apply_advice: true });
  });
  it('shows why the external AI could not be used', async () => {
    getSession.mockResolvedValue({ data: { session: { access_token: 'fixture-token' } }, error: null });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ message: 'AI bên ngoài đã hết lượt miễn phí. Hãy thử lại sau.' }), { status: 503 })));
    const failure = await refreshInsight().catch((error: unknown) => error);
    expect(errorMessage(failure)).toContain('hết lượt miễn phí');
  });
  it('summarises one or several products', () => {
    const product = { product_id: 'A4', product_name: 'Giấy A4', base_unit: 'ram' };
    const alert = { products: [product], transaction_ids: ['1', '2'], quantity_base: 1200 } as AiAlert;
    expect(alertSummary(alert)).toBe('Xuất 1.200 ram Giấy A4 trong 2 lượt');
    expect(alertSummary({ ...alert, products: [product, { ...product, product_id: 'B' }] })).toBe('Xuất 2 mặt hàng trong 2 lượt');
  });
});
