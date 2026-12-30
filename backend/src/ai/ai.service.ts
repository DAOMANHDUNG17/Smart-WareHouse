import { BadRequestException, ConflictException, HttpException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, ServiceUnavailableException } from '@nestjs/common';
import type { Subscription } from 'rxjs';
import type { BusinessUser } from '../auth/auth.types';
import { DatabaseService } from '../database/database.service';
import { RealtimeBus } from '../realtime/realtime-bus.service';
import { AdvisorService } from './advisor.service';
import type { Advice } from './advisor.service';
import type { AlertStatus, PatchRestockDto } from './ai.dto';
import { upcomingEvents } from './calendar';
import { doubtsDemand, findAnomalies } from './detector';
import type { AccessEvent, AlertKind, Finding, Movement, Reason } from './detector';
import { DEFAULT_LEAD_DAYS, planRestock } from './restock';
import type { Pack, Sale } from './restock';

type Row = Record<string, unknown>;
type Query = (text: string, parameters?: (string | number | boolean | null)[]) => PromiseLike<unknown>;
export interface Alert {
  alert_id: string | null; risk: number; kind: AlertKind; status: AlertStatus; reasons: Reason[]; transaction_ids: string[];
  user_id: string; display_name: string | null; username: string | null; products: { product_id: string; product_name: string; base_unit: string }[];
  movements: { at: string; quantity: number; product_id: string; point_name: string }[]; quantity_base: number; first_at: string; last_at: string; reviewed_by: string | null; reviewed_at: string | null;
}
interface Insight extends Advice { created_at: string; model: string }

const DAY = 86_400_000;
const HISTORY_DAYS = 180, MAX_ROWS = 10_000, ALERT_WINDOW_DAYS = 30, MIN_GAP_MS = 20_000, REFRESH_MS = 10 * 60_000, INSIGHT_GAP_MS = 60_000, APPROVAL_DAYS = 7;
const iso = (value: unknown) => new Date(value as string | Date).toISOString();
const json = <T>(value: unknown) => (typeof value === 'string' ? JSON.parse(value) : value) as T;

@Injectable()
export class AiService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AiService.name);
  private ready?: { ok: boolean; at: number };
  private last?: { at: number; findings: Finding[]; trained: boolean; rows: number };
  private running?: Promise<void>;
  private dirty = true;
  private timer?: NodeJS.Timeout;
  private subscription?: Subscription;
  private insightAt = 0;

  constructor(private readonly database: DatabaseService, private readonly realtime: RealtimeBus, private readonly advisor: AdvisorService) {}

  onModuleInit() {
    // Look at new movements shortly after they commit, never inside the movement request itself.
    this.subscription = this.realtime.events.subscribe(({ topics }) => {
      if (!topics.includes('stock')) return;
      this.dirty = true;
      const wait = Math.max(3_000, (this.last?.at ?? 0) + MIN_GAP_MS - Date.now());
      this.timer ??= setTimeout(() => { this.timer = undefined; void this.analyze().catch(() => undefined); }, wait).unref();
    });
  }
  onModuleDestroy() { this.subscription?.unsubscribe(); clearTimeout(this.timer); }

  /** False until docs/final/AI_MIGRATION.sql has been run; results are then shown but cannot be saved. */
  private async tables(): Promise<boolean> {
    if (this.ready && (this.ready.ok || Date.now() - this.ready.at < 60_000)) return this.ready.ok;
    let ok = false;
    try { ok = typeof this.database.relationExists === 'function' && await this.database.relationExists('public.ai_alerts'); } catch { /* retried in a minute */ }
    this.ready = { ok, at: Date.now() };
    return ok;
  }
  private async requireTables() {
    if (!(await this.tables())) throw new ServiceUnavailableException('Chưa tạo bảng cho phần AI. Chạy docs/final/AI_MIGRATION.sql trên database.');
  }

  /** One analysis at a time; callers share the running one. */
  private analyze(): Promise<void> {
    return this.running ??= this.runAnalysis().catch((error: unknown) => {
      this.logger.error(`Analysis failed: ${(error as Error)?.message ?? 'unknown error'}`);
      throw new ServiceUnavailableException('Không phân tích được dữ liệu kho.');
    }).finally(() => { this.running = undefined; });
  }
  private async fresh() {
    const age = Date.now() - (this.last?.at ?? 0);
    if (!this.last || age > REFRESH_MS || (this.dirty && age > MIN_GAP_MS)) await this.analyze();
    return this.last!;
  }

  private async runAnalysis() {
    this.dirty = false;
    const now = Date.now(), from = new Date(now - HISTORY_DAYS * DAY).toISOString();
    const rows = (await this.database.query(`SELECT * FROM (SELECT transaction_id::text, product_id, user_id::text, quantity_base::text, created_at
      FROM public.stock_transactions WHERE movement_type = 'OUT' AND created_at >= $1::timestamptz ORDER BY created_at DESC, transaction_id DESC LIMIT ${MAX_ROWS}) recent
      ORDER BY created_at, transaction_id`, [from]) as Row[]).map((row): Movement => ({ id: row.transaction_id as string, product: row.product_id as string, user: row.user_id as string, quantity: Number(row.quantity_base), at: new Date(row.created_at as Date).getTime() }));
    let events: AccessEvent[] = [];
    if (typeof this.database.relationExists === 'function' && await this.database.relationExists('public.audit_logs')) {
      events = (await this.database.query(`SELECT * FROM (SELECT action, coalesce(actor_user_id::text, target_id) AS user_id, ip_address, created_at, log_id FROM public.audit_logs
        WHERE action IN ('LOGIN', 'LOGIN_FAILED', 'ACCESS_DENIED') AND created_at >= $1::timestamptz ORDER BY created_at DESC, log_id DESC LIMIT ${MAX_ROWS}) recent
        ORDER BY created_at, log_id`, [from]) as Row[]).filter(row => row.user_id).map(row => ({ action: row.action as AccessEvent['action'], user: row.user_id as string, ip: row.ip_address as string | null, at: new Date(row.created_at as Date).getTime() }));
    }
    const started = performance.now();
    const { findings, trained } = findAnomalies(rows, events, now - ALERT_WINDOW_DAYS * DAY);
    this.logger.log(`Analyzed ${rows.length} movements in ${Math.round(performance.now() - started)} ms: ${findings.length} open incidents`);
    const added = await this.tables() ? await this.store(findings) : 0;
    this.last = { at: now, findings, trained, rows: rows.length };
    if (added) this.realtime.publish({ topics: ['ai'] });
  }

  /** Keeps what an admin already decided: a transaction that belongs to a stored alert is never reported twice. */
  private store(findings: Finding[]): Promise<number> {
    if (!findings.length) return Promise.resolve(0);
    return this.database.transaction(async query => {
      await query(`SELECT pg_advisory_xact_lock(hashtextextended('ai_alerts', 0))`);
      const stored = (await query(`SELECT alert_id::text, status, transaction_ids FROM public.ai_alerts WHERE last_at >= $1::timestamptz`, [new Date(Math.min(...findings.map(f => f.from)) - DAY).toISOString()]) as unknown as Row[])
        .map(row => ({ id: row.alert_id as string, status: row.status as AlertStatus, ids: json<string[]>(row.transaction_ids) }));
      let changed = 0;
      for (const finding of findings) {
        const known = stored.filter(alert => alert.ids.some(id => finding.ids.includes(id)));
        const fresh = finding.ids.filter(id => !known.some(alert => alert.ids.includes(id)));
        if (known.length && !fresh.length) continue;
        const open = known.find(alert => alert.status === 'NEW');
        const values = [finding.risk, finding.kind, JSON.stringify(finding.reasons), JSON.stringify(open ? [...new Set([...open.ids, ...finding.ids])] : fresh),
          finding.user, JSON.stringify(finding.products), String(finding.quantity), new Date(finding.from).toISOString(), new Date(finding.to).toISOString()];
        if (open) await query(`UPDATE public.ai_alerts SET risk = GREATEST(risk, $1), kind = $2, reasons = $3::text::jsonb, transaction_ids = $4::text::jsonb, user_id = $5::bigint, product_ids = $6::text::jsonb,
          quantity_base = $7::bigint, first_at = $8::timestamptz, last_at = $9::timestamptz WHERE alert_id = $10::bigint`, [...values, open.id]);
        else await query(`INSERT INTO public.ai_alerts (risk, kind, reasons, transaction_ids, user_id, product_ids, quantity_base, first_at, last_at)
          VALUES ($1, $2, $3::text::jsonb, $4::text::jsonb, $5::bigint, $6::text::jsonb, $7::bigint, $8::timestamptz, $9::timestamptz)`, values);
        changed++;
      }
      return changed;
    });
  }

  private async storedAlerts(): Promise<Row[]> {
    return await this.database.query(`SELECT alert_id::text, risk, kind, status, reasons, transaction_ids, user_id::text, product_ids, quantity_base::text, first_at, last_at, reviewed_by_name, reviewed_at
      FROM public.ai_alerts ORDER BY (status = 'NEW') DESC, last_at DESC, alert_id DESC LIMIT 200`) as unknown as Row[];
  }

  async alerts(): Promise<{ data: Alert[]; count: number; status: { saved: boolean; trained: boolean; movements: number; analyzed_at: string } }> {
    const last = await this.fresh(), saved = await this.tables();
    try {
      const rows: Row[] = saved ? await this.storedAlerts() : last.findings.map(f => ({ alert_id: null, risk: f.risk, kind: f.kind, status: 'NEW', reasons: f.reasons, transaction_ids: f.ids,
        user_id: f.user, product_ids: f.products, quantity_base: f.quantity, first_at: f.from, last_at: f.to, reviewed_by_name: null, reviewed_at: null })).reverse();
      const users = new Map((await this.database.query('SELECT user_id::text, username, display_name FROM public.users') as unknown as Row[]).map(row => [row.user_id as string, row]));
      const products = new Map((await this.database.query('SELECT product_id, product_name, base_unit FROM public.products') as unknown as Row[]).map(row => [row.product_id as string, row]));
      const ids = [...new Set(rows.flatMap(row => json<string[]>(row.transaction_ids)))];
      const moves = new Map((ids.length ? await this.database.query(`SELECT t.transaction_id::text, t.product_id, t.quantity_base::text, t.created_at, s.point_name FROM public.stock_transactions t
        JOIN public.scan_points s ON s.scan_point_id = t.scan_point_id WHERE t.transaction_id IN (SELECT value::uuid FROM jsonb_array_elements_text($1::text::jsonb))`, [JSON.stringify(ids)]) as unknown as Row[] : [])
        .map(row => [row.transaction_id as string, { at: iso(row.created_at), quantity: Number(row.quantity_base), product_id: row.product_id as string, point_name: row.point_name as string }]));
      const data = rows.map((row): Alert => {
        const user = users.get(row.user_id as string);
        return { alert_id: row.alert_id as string | null, risk: Number(row.risk), kind: row.kind as AlertKind, status: row.status as AlertStatus, reasons: json(row.reasons), transaction_ids: json(row.transaction_ids),
          user_id: row.user_id as string, display_name: (user?.display_name as string) ?? null, username: (user?.username as string) ?? null,
          products: json<string[]>(row.product_ids).map(id => ({ product_id: id, product_name: (products.get(id)?.product_name as string) ?? id, base_unit: (products.get(id)?.base_unit as string) ?? '' })),
          movements: json<string[]>(row.transaction_ids).flatMap(id => moves.get(id) ?? []).sort((a, b) => a.at.localeCompare(b.at)), quantity_base: Number(row.quantity_base), first_at: iso(row.first_at), last_at: iso(row.last_at), reviewed_by: row.reviewed_by_name as string | null, reviewed_at: row.reviewed_at ? iso(row.reviewed_at) : null };
      });
      return { data, count: data.length, status: { saved, trained: last.trained, movements: last.rows, analyzed_at: new Date(last.at).toISOString() } };
    } catch { throw new ServiceUnavailableException('Không tải được cảnh báo.'); }
  }

  async review(id: string, status: AlertStatus, actor: BusinessUser) {
    await this.requireTables();
    const open = status === 'NEW';
    const rows = await this.database.query(`UPDATE public.ai_alerts SET status = $2, reviewed_by = $3::bigint, reviewed_by_name = $4, reviewed_at = CASE WHEN $3::bigint IS NULL THEN NULL ELSE now() END
      WHERE alert_id = $1::bigint RETURNING alert_id::text, status`, [id, status, open ? null : String(actor.user_id), open ? null : actor.display_name ?? actor.username ?? null]) as unknown as Row[];
    if (!rows[0]) throw new NotFoundException('Không tìm thấy cảnh báo.');
    return { data: rows[0] };
  }

  /** Transactions an admin has not cleared; false alarms count as real demand again. */
  private async suspects(): Promise<Set<string>> {
    const last = await this.fresh();
    if (!(await this.tables())) return new Set(last.findings.filter(finding => doubtsDemand(finding.reasons)).flatMap(finding => finding.ids));
    const rows = await this.database.query(`SELECT transaction_ids, reasons, status FROM public.ai_alerts WHERE status <> 'FALSE_ALARM' AND last_at >= $1::timestamptz`, [new Date(Date.now() - (HISTORY_DAYS + 5) * DAY).toISOString()]) as unknown as Row[];
    return new Set(rows.filter(row => row.status !== 'NEW' || doubtsDemand(json<Reason[]>(row.reasons))).flatMap(row => json<string[]>(row.transaction_ids)));
  }

  private async insight(query: Query = (text, parameters) => this.database.query(text, parameters)): Promise<Insight | null> {
    if (!(await this.tables())) return null;
    const rows = await query(`SELECT created_at, model, advice FROM public.ai_insights WHERE id = 1`) as Row[];
    return rows[0] ? { created_at: iso(rows[0].created_at), model: rows[0].model as string, ...json<Advice>(rows[0].advice) } : null;
  }

  async restock(excludeSuspects: boolean) {
    const now = Date.now(), today = new Date(now + 7 * 3_600_000).toISOString().slice(0, 10);
    const suspects = await this.suspects(), saved = await this.tables();
    try {
      const products = await this.database.query(`SELECT p.product_id, p.product_name, p.base_unit, i.quantity_base::text AS stock FROM public.products p
        JOIN public.inventory i ON i.product_id = p.product_id WHERE p.is_active ORDER BY p.product_id`) as unknown as Row[];
      const units = await this.database.query('SELECT product_id, unit_name, conversion_factor FROM public.product_units') as unknown as Row[];
      const moves = await this.database.query(`SELECT transaction_id::text, product_id, quantity_base::text, created_at FROM public.stock_transactions
        WHERE movement_type = 'OUT' AND created_at >= $1::timestamptz`, [new Date(now - HISTORY_DAYS * DAY).toISOString()]) as unknown as Row[];
      const settings = new Map((saved ? await this.database.query(`SELECT product_id, lead_days, adjust_percent, adjust_event, adjust_until::text, approved_quantity::text, approved_at, approved_by_name FROM public.ai_restock`) as unknown as Row[] : []).map(row => [row.product_id as string, row]));
      const insight = await this.insight();
      const sales = new Map<string, Sale[]>(), packs = new Map<string, Pack[]>();
      for (const row of moves) { const id = row.product_id as string; if (!sales.has(id)) sales.set(id, []); sales.get(id)!.push({ at: new Date(row.created_at as Date).getTime(), quantity: Number(row.quantity_base), suspect: suspects.has(row.transaction_id as string) }); }
      for (const row of units) { const id = row.product_id as string; if (!packs.has(id)) packs.set(id, []); packs.get(id)!.push({ name: row.unit_name as string, factor: Number(row.conversion_factor) }); }
      const data = products.map(product => {
        const id = product.product_id as string, setting = settings.get(id), advice = insight?.items[id], leadDays = Number(setting?.lead_days ?? DEFAULT_LEAD_DAYS);
        // A seasonal adjustment ends with its event instead of silently inflating later orders.
        const applied = setting?.adjust_percent != null && String(setting.adjust_until) >= today ? { percent: Number(setting.adjust_percent), event: setting.adjust_event as string } : null;
        const plan = (percent: number, exclude: boolean) => planRestock({ sales: sales.get(id) ?? [], stock: Number(product.stock), leadDays, adjustPercent: percent, packs: packs.get(id) ?? [], baseUnit: product.base_unit as string, excludeSuspects: exclude, now });
        const current = advice && advice.until >= today ? advice : null;
        const approved = setting?.approved_at && now - new Date(setting.approved_at as Date).getTime() < APPROVAL_DAYS * DAY;
        return { product_id: id, product_name: product.product_name as string, base_unit: product.base_unit as string, stock: Number(product.stock), lead_days: leadDays, ...plan(applied?.percent ?? 0, excludeSuspects),
          applied, advice: current && { ...current, quantity: plan(current.percent, excludeSuspects).quantity }, quantity_without_adjustment: plan(0, excludeSuspects).quantity,
          quantity_other_filter: plan(applied?.percent ?? 0, !excludeSuspects).quantity,
          approved: approved ? { quantity: Number(setting.approved_quantity), at: iso(setting.approved_at), by: setting.approved_by_name as string | null } : null };
      }).sort((a, b) => (a.days_left ?? Infinity) - (b.days_left ?? Infinity) || a.product_id.localeCompare(b.product_id));
      return { data, count: data.length, saved, external_ai: this.advisor.enabled, events: upcomingEvents(now), insight: insight && { summary: insight.summary, created_at: insight.created_at, model: insight.model } };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`Restock failed: ${(error as Error)?.message ?? 'unknown error'}`);
      throw new ServiceUnavailableException('Không tính được gợi ý nhập hàng.');
    }
  }

  async updateRestock(id: string, dto: PatchRestockDto, excludeSuspects: boolean, actor: BusinessUser) {
    if (dto.lead_days === undefined && dto.apply_advice === undefined && !dto.approve) throw new BadRequestException('Không có thay đổi nào.');
    await this.requireTables();
    const item = (await this.restock(excludeSuspects)).data.find(row => row.product_id === id);
    if (!item) throw new NotFoundException('Không tìm thấy sản phẩm đang hoạt động.');
    // The browser only says yes or no: percentages and quantities always come from the server.
    if (dto.apply_advice && !item.advice) throw new ConflictException('Không còn đề xuất nào của AI cho sản phẩm này.');
    if (dto.approve && !item.quantity) throw new ConflictException('Sản phẩm này chưa cần nhập.');
    const run = (sql: string, values: (string | number | null)[]) => this.database.query(sql, [id, String(actor.user_id), ...values]);
    await this.database.query('INSERT INTO public.ai_restock (product_id) VALUES ($1) ON CONFLICT (product_id) DO NOTHING', [id]);
    if (dto.lead_days !== undefined) await run('UPDATE public.ai_restock SET lead_days = $3, updated_by = $2::bigint, updated_at = now() WHERE product_id = $1', [dto.lead_days]);
    if (dto.apply_advice !== undefined) await run('UPDATE public.ai_restock SET adjust_percent = $3, adjust_event = $4, adjust_until = $5::date, updated_by = $2::bigint, updated_at = now() WHERE product_id = $1',
      dto.apply_advice ? [item.advice!.percent, item.advice!.event, item.advice!.until] : [null, null, null]);
    if (dto.approve) await run('UPDATE public.ai_restock SET approved_quantity = $3::bigint, approved_by_name = $4, approved_at = now(), updated_by = $2::bigint, updated_at = now() WHERE product_id = $1', [String(item.quantity), actor.display_name ?? actor.username ?? null]);
    return { data: (await this.restock(excludeSuspects)).data.find(row => row.product_id === id) };
  }

  async refreshInsight() {
    await this.requireTables();
    if (Date.now() - this.insightAt < INSIGHT_GAP_MS) throw new ConflictException('Vừa phân tích xong. Hãy đợi một phút rồi thử lại.');
    this.insightAt = Date.now();
    const { data, events } = await this.restock(true);
    if (!events.length) throw new ConflictException('Trong 30 ngày tới không có sự kiện nào trong lịch để phân tích.');
    const advice = await this.advisor.advise(data.filter(row => row.per_week > 0).map(row => ({ ...row, name: row.product_name, unit: row.base_unit })), events);
    await this.database.query(`INSERT INTO public.ai_insights (id, created_at, model, advice) VALUES (1, now(), $1, $2::text::jsonb)
      ON CONFLICT (id) DO UPDATE SET created_at = excluded.created_at, model = excluded.model, advice = excluded.advice`, [this.advisor.model, JSON.stringify(advice)]);
    return { data: { summary: advice.summary, suggestions: Object.keys(advice.items).length } };
  }
}
