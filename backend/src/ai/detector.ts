/**
 * Anomaly detection on outgoing stock movements. Same features as ai/detect.py, where the method was compared
 * on simulated data. Pure functions: no database, no clock, no unseeded randomness.
 */
export interface Movement { id: string; product: string; user: string; quantity: number; at: number }
export interface AccessEvent { action: 'LOGIN' | 'LOGIN_FAILED' | 'ACCESS_DENIED'; user: string; ip: string | null; at: number }
export interface Reason { code: string; text: string; usual: string; weight: number }
export type AlertKind = 'ACCOUNT' | 'SPLIT' | 'LARGE' | 'AFTER_HOURS' | 'UNUSUAL';
export interface Finding { ids: string[]; user: string; products: string[]; from: number; to: number; quantity: number; risk: number; kind: AlertKind; reasons: Reason[] }
export interface Features {
  sizeRatio: number; afterHours: number; userRows1h: number; sameProduct1h: number;
  rarity: number; failed24h: number; denied24h: number; newIp: number; usual: number;
}

const HOUR = 3_600_000, DAY = 24 * HOUR, VN_OFFSET = 7 * HOUR;
export const OPEN = 7.5, CLOSE = 17.5; // working hours, Asia/Ho_Chi_Minh
export const ALERT_AT = 60;
const MIN_TRAINING = 300, TREES = 100, SAMPLE = 512, ALERTS_PER_DAY = 2;
const numeric = ['sizeRatio', 'afterHours', 'userRows1h', 'sameProduct1h', 'rarity', 'failed24h', 'denied24h', 'newIp'] as const;

export const vnClock = (at: number) => ((at + VN_OFFSET) % DAY) / HOUR;
const clockText = (at: number) => new Date(at + VN_OFFSET).toISOString().slice(11, 16);
const n = (value: number) => value.toLocaleString('vi-VN', { maximumFractionDigits: 0 });
/** Behind a reverse proxy the recorded address can be the proxy's own; such addresses say nothing about the user. */
const publicIp = (ip: string | null) => ip && !/^(::ffff:)?(10\.|127\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)|^(::1$|f[cd]|fe80)/i.test(ip) ? ip : null;

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b), middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}
const entry = <K, V>(map: Map<K, V>, key: K, make: () => V): V => { let value = map.get(key); if (value === undefined) map.set(key, value = make()); return value; };

/** Rows and events must be sorted by time. Each row only uses what happened before it. */
export function buildFeatures(rows: readonly Movement[], events: readonly AccessEvent[]): Features[] {
  const failed = new Map<string, number[]>(), denied = new Map<string, number[]>(), ips = new Map<string, Set<string>>(), fresh = new Map<string, boolean>();
  const sizes = new Map<string, number[]>(), recent = new Map<string, Movement[]>(), pairs = new Map<string, number>(), totals = new Map<string, number>();
  const within = (list: number[] | undefined, at: number) => list?.filter(time => at - time <= DAY).length ?? 0;
  let next = 0;
  return rows.map(row => {
    for (; next < events.length && events[next]!.at <= row.at; next++) {
      const event = events[next]!;
      if (event.action === 'LOGIN_FAILED') entry(failed, event.user, () => []).push(event.at);
      else if (event.action === 'ACCESS_DENIED') entry(denied, event.user, () => []).push(event.at);
      else {
        const ip = publicIp(event.ip), known = entry(ips, event.user, () => new Set<string>());
        fresh.set(event.user, !!ip && known.size > 0 && !known.has(ip));
        if (ip) known.add(ip);
      }
    }
    const window = entry(recent, row.user, () => []).filter(other => row.at - other.at <= HOUR);
    const history = entry(sizes, row.product, () => []);
    const usual = history.length >= 5 ? median(history.slice(-200)) : row.quantity;
    const pair = `${row.user}|${row.product}`, clock = vnClock(row.at);
    const features: Features = {
      sizeRatio: Math.log(row.quantity / usual), afterHours: Math.max(0, OPEN - clock, clock - CLOSE), userRows1h: window.length,
      sameProduct1h: window.filter(other => other.product === row.product).length,
      rarity: -Math.log(((pairs.get(pair) ?? 0) + 1) / ((totals.get(row.user) ?? 0) + 30)),
      failed24h: within(failed.get(row.user), row.at), denied24h: within(denied.get(row.user), row.at), newIp: fresh.get(row.user) ? 1 : 0, usual,
    };
    window.push(row); recent.set(row.user, window); history.push(row.quantity);
    pairs.set(pair, (pairs.get(pair) ?? 0) + 1); totals.set(row.user, (totals.get(row.user) ?? 0) + 1);
    return features;
  });
}

const vector = (f: Features) => numeric.map(key => f[key]);

type Node = { size: number } | { feature: number; split: number; left: Node; right: Node };
/** Average path length of an unsuccessful search in a binary tree of n points (Liu et al., Isolation Forest). */
const pathLength = (size: number) => size <= 1 ? 0 : size === 2 ? 1 : 2 * (Math.log(size - 1) + 0.5772156649) - 2 * (size - 1) / size;

/** Isolation Forest with a fixed seed, so the same data always gives the same scores. */
export function isolationForest(data: number[][], trees = TREES, sample = SAMPLE, seed = 1): (point: number[]) => number {
  let state = seed;
  const random = () => { state = (state + 0x6d2b79f5) | 0; let t = Math.imul(state ^ (state >>> 15), 1 | state); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const size = Math.min(sample, data.length), limit = Math.ceil(Math.log2(Math.max(size, 2)));
  const grow = (points: number[][], depth: number): Node => {
    if (depth >= limit || points.length <= 1) return { size: points.length };
    const ranges = points[0]!.map((_, feature) => {
      let low = Infinity, high = -Infinity;
      for (const point of points) { low = Math.min(low, point[feature]!); high = Math.max(high, point[feature]!); }
      return { feature, low, high };
    }).filter(range => range.high > range.low);
    if (!ranges.length) return { size: points.length };
    const { feature, low, high } = ranges[Math.floor(random() * ranges.length)]!;
    const split = low + random() * (high - low);
    return { feature, split, left: grow(points.filter(p => p[feature]! <= split), depth + 1), right: grow(points.filter(p => p[feature]! > split), depth + 1) };
  };
  const forest = Array.from({ length: trees }, () => {
    const pool = data.slice();
    for (let i = 0; i < size; i++) { const j = i + Math.floor(random() * (pool.length - i)); [pool[i], pool[j]] = [pool[j]!, pool[i]!]; }
    return grow(pool.slice(0, size), 0);
  });
  const scale = pathLength(size) || 1;
  return point => {
    let total = 0;
    for (let node of forest) {
      let depth = 0;
      while ('split' in node) { node = point[node.feature]! <= node.split ? node.left : node.right; depth++; }
      total += depth + pathLength(node.size);
    }
    return 2 ** (-total / trees / scale);
  };
}

function reasonsFor(row: Movement, f: Features): Reason[] {
  const reasons: Reason[] = [];
  const add = (code: string, strength: number, text: string, usual: string) => reasons.push({ code, text, usual, weight: Math.round(Math.min(1, strength) * 100) });
  if (f.sizeRatio >= Math.log(4)) add('LARGE', f.sizeRatio / Math.log(12), `Xuất ${n(row.quantity)} đơn vị trong một lượt`, `thường ngày: khoảng ${n(f.usual)}`);
  if (f.sameProduct1h >= 4) add('SPLIT', f.sameProduct1h / 7, `${f.sameProduct1h + 1} lượt cùng mặt hàng trong 1 giờ`, 'thường ngày: dưới 5 lượt');
  if (f.afterHours > 0) add('AFTER_HOURS', 0.4 + f.afterHours * 0.15, `Xuất lúc ${clockText(row.at)}`, 'giờ làm việc: 07:30–17:30');
  // Failed logins are reported without signing in, so anyone can fake them: never enough for an alert alone.
  if (f.failed24h >= 3) add('FAILED_LOGIN', Math.min(0.6, f.failed24h / 6), `${f.failed24h} lần đăng nhập sai trong 24 giờ`, 'thường ngày: dưới 3 lần');
  if (f.newIp && f.denied24h) add('NEW_IP', 0.6, 'Đăng nhập từ IP mới và bị từ chối quyền', 'thường ngày: IP đã từng dùng');
  return reasons;
}
const ruleRisk = (reasons: Reason[]) => 100 * (1 - reasons.reduce((left, reason) => left * (1 - 0.9 * reason.weight / 100), 1));

function kindOf(reasons: Reason[]): AlertKind {
  const has = (code: string) => reasons.some(reason => reason.code === code);
  return has('FAILED_LOGIN') || has('NEW_IP') ? 'ACCOUNT' : has('SPLIT') ? 'SPLIT' : has('LARGE') ? 'LARGE' : has('AFTER_HOURS') ? 'AFTER_HOURS' : 'UNUSUAL';
}

export interface Scored { risk: number; reasons: Reason[] }
/** Risk 0-99 per row: explicit rules, raised by the forest once there is enough history to learn from. */
export function scoreMovements(rows: readonly Movement[], features: readonly Features[]): { scored: Scored[]; trained: boolean } {
  const trained = rows.length >= MIN_TRAINING;
  let forest: number[] = [], cutoff = Infinity;
  if (trained) {
    const data = features.map(vector), score = isolationForest(data);
    forest = data.map(score);
    const days = Math.max(1, (rows.at(-1)!.at - rows[0]!.at) / DAY);
    // An alert budget sets the cut-off; the floor keeps a calm warehouse free of alerts.
    cutoff = Math.max(0.6, [...forest].sort((a, b) => b - a)[Math.min(forest.length - 1, Math.floor(ALERTS_PER_DAY * days))]!);
  }
  const scored = rows.map((row, i) => {
    const reasons = reasonsFor(row, features[i]!);
    let risk = ruleRisk(reasons);
    if (trained && forest[i]! >= cutoff) {
      risk = Math.max(risk, ALERT_AT + 35 * Math.min(1, (forest[i]! - cutoff) / 0.15));
      if (!reasons.length) reasons.push({ code: 'COMBINED', text: 'Tổ hợp nhiều dấu hiệu nhỏ khác thói quen', usual: 'mô hình học từ lịch sử xuất kho', weight: 50 });
    }
    return { risk: Math.min(99, Math.round(risk)), reasons: reasons.sort((a, b) => b.weight - a.weight) };
  });
  return { scored, trained };
}

/** If only the account looks odd the sale still counts as demand; otherwise faked failed logins could erase real sales from the forecast. */
export const doubtsDemand = (reasons: readonly Reason[]) => reasons.some(reason => reason.code !== 'FAILED_LOGIN' && reason.code !== 'NEW_IP');

/** Joins flagged rows of one account that follow each other within an hour, so one incident is one alert. */
export function findAnomalies(rows: readonly Movement[], events: readonly AccessEvent[], since: number): { findings: Finding[]; trained: boolean } {
  const { scored, trained } = scoreMovements(rows, buildFeatures(rows, events));
  const open = new Map<string, Finding>(), findings: Finding[] = [];
  rows.forEach((row, i) => {
    const { risk, reasons } = scored[i]!;
    if (row.at < since || risk < ALERT_AT) return;
    let finding = open.get(row.user);
    if (!finding || row.at - finding.to > HOUR) {
      finding = { ids: [], user: row.user, products: [], from: row.at, to: row.at, quantity: 0, risk: 0, kind: 'UNUSUAL', reasons: [] };
      open.set(row.user, finding); findings.push(finding);
    }
    const members = [row];
    // The first rows of a split look normal on their own; they belong to the same incident.
    if (reasons.some(reason => reason.code === 'SPLIT')) for (let j = i - 1; j >= 0 && row.at - rows[j]!.at <= HOUR; j--) if (rows[j]!.user === row.user && rows[j]!.product === row.product) members.push(rows[j]!);
    for (const member of members) {
      if (finding.ids.includes(member.id)) continue;
      finding.ids.push(member.id); finding.quantity += member.quantity; finding.from = Math.min(finding.from, member.at); finding.to = Math.max(finding.to, member.at);
      if (!finding.products.includes(member.product)) finding.products.push(member.product);
    }
    finding.risk = Math.max(finding.risk, risk);
    for (const reason of reasons) {
      const same = finding.reasons.findIndex(other => other.code === reason.code);
      if (same < 0) finding.reasons.push(reason); else if (reason.weight >= finding.reasons[same]!.weight) finding.reasons[same] = reason;
    }
    finding.reasons.sort((a, b) => b.weight - a.weight);
    if (finding.reasons.length > 1) finding.reasons = finding.reasons.filter(reason => reason.code !== 'COMBINED');
    finding.kind = kindOf(finding.reasons);
  });
  return { findings, trained };
}
