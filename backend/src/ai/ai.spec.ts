import { ConfigService } from '@nestjs/config';
import { AdvisorService, readAdvice } from './advisor.service';
import { upcomingEvents } from './calendar';
import { doubtsDemand, findAnomalies } from './detector';
import type { AccessEvent, Movement } from './detector';
import { planRestock, tsb } from './restock';

const DAY = 86_400_000, HOUR = 3_600_000;
const at = (text: string) => Date.parse(`${text}+07:00`);
/** 60 calm working days: two products, two users, ten movements a day. */
function calm(): Movement[] {
  const rows: Movement[] = [];
  for (let day = 0; day < 60; day++) for (let turn = 0; turn < 10; turn++) {
    rows.push({ id: `n${day}-${turn}`, product: turn % 2 ? 'PEN' : 'PAPER', user: turn % 4 < 2 ? '1' : '2', quantity: 8 + (day * 7 + turn * 3) % 5, at: at('2026-10-01T08:00:00') + day * DAY + turn * 0.9 * HOUR });
  }
  return rows;
}
const start = at('2026-11-30T08:00:00');
const detect = (extra: Movement[], events: AccessEvent[] = []) => findAnomalies([...calm(), ...extra].sort((a, b) => a.at - b.at), events, start - 2 * DAY);

describe('anomaly detector', () => {
  it('stays quiet on a calm warehouse', () => { expect(detect([])).toEqual({ findings: [], trained: true }); });

  it('joins a split withdrawal into one alert that includes its first, normal-looking rows', () => {
    const { findings } = detect(Array.from({ length: 9 }, (_, i) => ({ id: `s${i}`, product: 'PEN', user: '1', quantity: 10, at: start + 3 * DAY + i * 4 * 60_000 })));
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({ kind: 'SPLIT', quantity: 90, products: ['PEN'], user: '1' });
    expect(findings[0]!.ids).toHaveLength(9);
  });

  it('flags one very large movement, and night work, with a readable reason', () => {
    const large = detect([{ id: 'big', product: 'PAPER', user: '2', quantity: 200, at: start + 3 * DAY }]).findings;
    expect(large).toMatchObject([{ kind: 'LARGE', ids: ['big'] }]);
    expect(large[0]!.reasons[0]!.text).toBe('Xuất 200 đơn vị trong một lượt');
    const night = detect([{ id: 'late', product: 'PAPER', user: '2', quantity: 30, at: at('2026-12-03T22:00:00') }]).findings;
    expect(night[0]!.reasons.map(reason => reason.text)).toContain('Xuất lúc 22:00');
  });

  it('does not let faked failed logins alone put a normal sale in doubt', () => {
    const now = start + 3 * DAY, sale = { id: 'sale', product: 'PEN', user: '1', quantity: 10, at: now };
    const events = Array.from({ length: 50 }, (_, i): AccessEvent => ({ action: 'LOGIN_FAILED', user: '1', ip: '203.0.113.9', at: now - HOUR + i }));
    const [finding] = detect([sale], events).findings;
    expect(finding?.kind ?? 'ACCOUNT').toBe('ACCOUNT');
    expect(finding ? doubtsDemand(finding.reasons) : false).toBe(false);
  });

  it('uses rules alone while there is little history', () => {
    expect(findAnomalies([{ id: 'a', product: 'PEN', user: '1', quantity: 5, at: start }], [], 0)).toEqual({ findings: [], trained: false });
  });
});

describe('restock plan', () => {
  const now = at('2026-12-30T10:00:00');
  const sales = Array.from({ length: 12 }, (_, week) => ({ at: now - week * 7 * DAY - HOUR, quantity: 40, suspect: false }));
  const base = { sales, stock: 36, leadDays: 7, adjustPercent: 0, packs: [{ name: 'thùng', factor: 5 }, { name: 'ram', factor: 1 }], baseUnit: 'ram', excludeSuspects: true, now };

  it('covers lead time plus one week and rounds up to whole packages', () => {
    expect(planRestock(base)).toMatchObject({ per_week: 40, safety: 0, need: 80, quantity: 45, packs: 9, days_left: 6, urgent: true, enough_history: true });
  });
  it('ignores suspicious movements only while the filter is on', () => {
    const poisoned = { ...base, sales: [...sales, { at: now - HOUR, quantity: 400, suspect: true }] };
    expect(planRestock(poisoned).quantity).toBe(45);
    expect(planRestock({ ...poisoned, excludeSuspects: false }).quantity).toBeGreaterThan(200);
  });
  it('still sees demand when the only sale is older than the last whole week', () => {
    for (const days of [3, 10, 20]) {
      const plan = planRestock({ ...base, stock: 0, sales: [{ at: now - days * DAY, quantity: 30, suspect: false }] });
      expect(plan.weeks.reduce((sum, week) => sum + week.clean, 0)).toBe(30);
      expect(plan).toMatchObject({ enough_history: false });
      expect(plan.quantity).toBeGreaterThan(0);
    }
  });
  it('orders nothing for a product that never sells', () => {
    expect(planRestock({ ...base, sales: [], stock: 0 })).toMatchObject({ quantity: 0, days_left: null, pace: 'NONE' });
  });
  it('forecasts lower for products that skip weeks', () => { expect(tsb([40, 0, 0, 40, 0, 0, 0, 0])).toBeLessThan(tsb([40, 40, 40, 40, 40, 40, 40, 40])); });
});

describe('external advice', () => {
  const events = [{ name: 'Mùa thi học kỳ I', from: '2026-12-15', to: '2027-01-20' }];
  const product = { product_id: 'A4', name: 'Giấy A4', unit: 'ram', per_week: 40.2, days_left: 6, pace: 'STEADY', active_days: 6 };
  const item = { ref: 'M1', event: 'Mùa thi học kỳ I', percent: 25, reason: 'In đề thi nhiều hơn.' };
  afterEach(() => { jest.restoreAllMocks(); });

  it('knows an exam season that crosses New Year', () => {
    expect(upcomingEvents(at('2026-12-30T10:00:00')).map(event => event.name)).toEqual(['Mùa thi học kỳ I', 'Tết Nguyên đán']);
    expect(upcomingEvents(at('2027-01-05T10:00:00'))[0]).toEqual(events[0]);
  });
  it('clamps percentages and drops invented products, events and links', () => {
    expect(readAdvice({ summary: 'Xem https://evil.test giấy trước', items: [{ ...item, percent: 9000 }, { ...item, ref: 'M9' }, { ...item, event: 'Khác' }] }, [product], events))
      .toEqual({ summary: 'Xem giấy trước', items: { A4: { percent: 50, event: 'Mùa thi học kỳ I', until: '2027-01-20', reason: 'In đề thi nhiều hơn.' } } });
    expect(readAdvice({ summary: 'x', items: [{ ...item, percent: 'nhiều' }] }, [product], events).items).toEqual({});
    expect(() => readAdvice({ items: [] }, [product], events)).toThrow();
  });

  const service = (env: Record<string, string>) => new AdvisorService(new ConfigService(env));
  it('sends names and totals only, with the key in the header', async () => {
    const send = jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ summary: 'Giấy trước', items: [item] }) } }] })));
    const extra = { ...product, user_id: '77', username: 'secret-user' };
    expect((await service({ AI_API_KEY: 'k' }).advise([extra], events)).advice.items.A4!.percent).toBe(25);
    const [url, options] = send.mock.calls[0]!;
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
    expect((options!.headers as Record<string, string>).Authorization).toBe('Bearer k');
    expect(options!.body).not.toMatch(/secret-user|"A4"|Bearer/);
  });
  it('moves on to the next model when one is overloaded, but not when the key is refused', async () => {
    const answer = JSON.stringify({ choices: [{ message: { content: JSON.stringify({ summary: 'Giấy trước', items: [item] }) } }] });
    const send = jest.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('{}', { status: 503 })).mockRejectedValueOnce(new DOMException('slow', 'TimeoutError')).mockResolvedValueOnce(new Response(answer));
    expect(await service({ AI_API_KEY: 'k', AI_MODEL: 'one, two,three' }).advise([product], events)).toMatchObject({ model: 'three', advice: { summary: 'Giấy trước' } });
    expect(send.mock.calls.map(([, options]) => JSON.parse(options!.body as string).model)).toEqual(['one', 'two', 'three']);
    send.mockClear().mockImplementation(async () => new Response('{}', { status: 503 }));
    await expect(service({ AI_API_KEY: 'k' }).advise([product], events)).rejects.toThrow('quá tải');
    expect(send).toHaveBeenCalledTimes(3);
    send.mockClear().mockImplementation(async () => new Response('{}', { status: 403 }));
    await expect(service({ AI_API_KEY: 'k' }).advise([product], events)).rejects.toThrow('từ chối');
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('explains a missing key, a used-up quota and a malformed answer', async () => {
    await expect(service({}).advise([product], events)).rejects.toThrow('Chưa cấu hình key AI');
    const send = jest.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('{}', { status: 429 }));
    await expect(service({ AI_API_KEY: 'k' }).advise([product], events)).rejects.toThrow('hết lượt');
    send.mockImplementation(async () => new Response(JSON.stringify({ choices: [{ message: { content: 'xin chào' } }] })));
    await expect(service({ AI_API_KEY: 'k' }).advise([product], events)).rejects.toThrow('không đúng định dạng');
  });
});
