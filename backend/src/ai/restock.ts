/** Demand forecast and restock quantity per product. TSB was within 2.1 points of the best WAPE in ai/README.md and needs no training. */
const DAY = 86_400_000, WEEK = 7 * DAY, MAX_WEEKS = 26, SERVICE_Z = 1.65, REVIEW_DAYS = 7;
export const DEFAULT_LEAD_DAYS = 7;

export interface Sale { at: number; quantity: number; suspect: boolean }
export interface Pack { name: string; factor: number }
export interface Plan {
  weeks: { clean: number; suspect: number }[]; per_week: number; adjusted_per_week: number; safety: number; need: number;
  quantity: number; packs: number; pack: Pack; days_left: number | null; urgent: boolean; enough_history: boolean; pace: 'STEADY' | 'RISING' | 'SPARSE' | 'NORMAL' | 'NONE'; active_days: number;
}

/** Teunter-Syntetos-Babai: tracks how often and how much sells, so products that skip weeks are not over-forecast. */
export function tsb(history: readonly number[], alpha = 0.2, beta = 0.1): number {
  if (!history.length) return 0;
  const first = history.slice(0, 8).filter(value => value > 0);
  let probability = history.filter(value => value > 0).length / history.length;
  let size = first.length ? first.reduce((a, b) => a + b, 0) / first.length : 0;
  for (const value of history) {
    if (value > 0) { probability += beta * (1 - probability); size = size ? size + alpha * (value - size) : value; }
    else probability *= 1 - beta;
  }
  return probability * size;
}

const mean = (values: readonly number[]) => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;

export function planRestock(input: { sales: readonly Sale[]; stock: number; leadDays: number; adjustPercent: number; packs: readonly Pack[]; baseUnit: string; excludeSuspects: boolean; now: number }): Plan {
  const { sales, stock, leadDays, now, excludeSuspects } = input;
  const past = sales.filter(sale => sale.at <= now && now - sale.at < MAX_WEEKS * WEEK);
  const oldest = past.reduce((low, sale) => Math.min(low, sale.at), now);
  // Whole seven-day windows ending now: neither a half-finished current week nor a partial first week drags the forecast down.
  const full = past.length ? Math.max(1, Math.floor((now - oldest) / WEEK)) : 0;
  // Unless every sale is in that partial week: leaving it out would report no demand for a product that does sell.
  const count = full && !past.some(sale => now - sale.at < full * WEEK) ? full + 1 : full;
  const weeks = Array.from({ length: count }, () => ({ clean: 0, suspect: 0 }));
  for (const sale of past) {
    const week = weeks[count - 1 - Math.floor((now - sale.at) / WEEK)];
    if (week) week[sale.suspect ? 'suspect' : 'clean'] += sale.quantity;
  }
  const history = weeks.map(week => week.clean + (excludeSuspects ? 0 : week.suspect));

  const perWeek = tsb(history), adjusted = perWeek * (1 + input.adjustPercent / 100), cover = (leadDays + REVIEW_DAYS) / 7;
  const average = mean(history);
  const spread = history.length >= 4 ? Math.sqrt(mean(history.map(value => (value - average) ** 2))) : perWeek * 0.3;
  const safety = Math.ceil(SERVICE_Z * spread * Math.sqrt(cover));
  const need = adjusted * cover + safety;
  const missing = perWeek > 0 ? Math.max(0, need - stock) : 0;
  // Smallest real package: rounds up without ordering far more than needed.
  const pack = input.packs.filter(p => p.factor > 1).sort((a, b) => a.factor - b.factor)[0] ?? { name: input.baseUnit, factor: 1 };
  const packs = Math.ceil(missing / pack.factor);
  const daysLeft = adjusted > 0 ? Math.floor(stock / (adjusted / 7)) : null;

  const recent = history.slice(-4), before = history.slice(-8, -4), soldShare = history.filter(value => value > 0).length / (history.length || 1);
  const days = new Set(past.filter(sale => now - sale.at < 4 * WEEK && !(excludeSuspects && sale.suspect)).map(sale => Math.floor((sale.at + 7 * 3_600_000) / DAY)));
  const activeDays = days.size / Math.min(4, count || 1);
  const pace = !past.length ? 'NONE' : soldShare < 0.75 ? 'SPARSE' : before.length === 4 && mean(recent) > mean(before) * 1.2 ? 'RISING' : activeDays >= 3 ? 'STEADY' : 'NORMAL';
  return { weeks, per_week: perWeek, adjusted_per_week: adjusted, safety, need, quantity: packs * pack.factor, packs, pack,
    days_left: daysLeft, urgent: daysLeft !== null && daysLeft <= leadDays, enough_history: full >= 6, pace, active_days: Math.round(activeDays * 10) / 10 };
}
