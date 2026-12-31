import type { RequestOptions } from './api-types';
import { authorizedGet, authorizedPatch, authorizedPost } from './backend-api';

export type AlertStatus = 'NEW' | 'CONFIRMED' | 'FALSE_ALARM' | 'COUNT';
export type AlertKind = 'ACCOUNT' | 'SPLIT' | 'LARGE' | 'AFTER_HOURS' | 'UNUSUAL';
export interface AiAlert {
  /** null: the AI tables do not exist yet, so the alert cannot be reviewed. */
  alert_id: string | null; risk: number; kind: AlertKind; status: AlertStatus;
  reasons: { code: string; text: string; usual: string; weight: number }[]; transaction_ids: string[];
  user_id: string; display_name: string | null; username: string | null;
  products: { product_id: string; product_name: string; base_unit: string }[];
  movements: { at: string; quantity: number; product_id: string; point_name: string }[];
  quantity_base: number; first_at: string; last_at: string; reviewed_by: string | null; reviewed_at: string | null;
}
export interface AiAlerts { data: AiAlert[]; count: number; status: { saved: boolean; trained: boolean; movements: number; analyzed_at: string } }
export interface RestockItem {
  product_id: string; product_name: string; base_unit: string; stock: number; lead_days: number;
  weeks: { clean: number; suspect: number }[]; per_week: number; adjusted_per_week: number; safety: number; need: number;
  quantity: number; packs: number; pack: { name: string; factor: number }; days_left: number | null; urgent: boolean; enough_history: boolean;
  pace: 'STEADY' | 'RISING' | 'SPARSE' | 'NORMAL' | 'NONE'; active_days: number;
  applied: { percent: number; event: string } | null;
  advice: { percent: number; event: string; until: string; reason: string; quantity: number } | null;
  quantity_without_adjustment: number; quantity_other_filter: number;
  approved: { quantity: number; at: string; by: string | null } | null;
}
export interface Restock {
  data: RestockItem[]; count: number; saved: boolean; external_ai: boolean; events: { name: string; from: string; to: string }[];
  insight: { summary: string; created_at: string; model: string } | null;
}
export interface RestockChange { lead_days?: number; apply_advice?: boolean; approve?: true }

export const getAiAlerts = (options: RequestOptions = {}) => authorizedGet<AiAlerts>('/ai/alerts', options);
export const reviewAiAlert = (id: string, status: AlertStatus) => authorizedPatch(`/ai/alerts/${encodeURIComponent(id)}`, { status });
export const getRestock = (excludeSuspects: boolean, options: RequestOptions = {}) => authorizedGet<Restock>(`/ai/restock?exclude_suspects=${excludeSuspects}`, options);
export const updateRestock = (productId: string, excludeSuspects: boolean, change: RestockChange) =>
  authorizedPatch(`/ai/restock/${encodeURIComponent(productId)}?exclude_suspects=${excludeSuspects}`, change);
/** The backend tries several models for up to 38 s. */
export const refreshInsight = () => authorizedPost('/ai/insight', {}, 45_000);

export const alertKinds: Record<AlertKind, { label: string; advice: string }> = {
  ACCOUNT: { label: 'Nghi bị chiếm tài khoản', advice: 'Gọi xác nhận với người dùng, đặt lại mật khẩu nếu cần và kiểm kê các mặt hàng liên quan.' },
  SPLIT: { label: 'Chia nhỏ lượng xuất', advice: 'Hỏi lý do tách lượt và đối chiếu với phiếu yêu cầu.' },
  LARGE: { label: 'Số lượng lớn bất thường', advice: 'Có thể là đơn hàng lớn hợp lệ. Kiểm tra phiếu yêu cầu trước.' },
  AFTER_HOURS: { label: 'Xuất ngoài giờ', advice: 'Xác nhận ca làm việc với người thực hiện, sau đó kiểm kê nếu không có lý do.' },
  UNUSUAL: { label: 'Khác thói quen', advice: 'Xem lại các lượt xuất và hỏi người thực hiện nếu chưa rõ lý do.' },
};
export const alertStatuses: Record<AlertStatus, { label: string; color: string }> = {
  NEW: { label: 'Chưa xem', color: 'error' }, CONFIRMED: { label: 'Đúng là bất thường', color: 'purple' },
  FALSE_ALARM: { label: 'Báo nhầm', color: 'default' }, COUNT: { label: 'Chờ kiểm kê', color: 'warning' },
};
export const paces: Record<RestockItem['pace'], string> = { STEADY: 'Ra vào liên tục', RISING: 'Đang tăng', SPARSE: 'Bán thưa', NORMAL: 'Bình thường', NONE: 'Chưa có lượt xuất' };
export const amount = (value: number) => Math.round(value).toLocaleString('vi-VN');

export function alertSummary(alert: AiAlert): string {
  const [first] = alert.products, turns = alert.transaction_ids.length > 1 ? ` trong ${alert.transaction_ids.length} lượt` : '';
  return first && alert.products.length === 1 ? `Xuất ${amount(alert.quantity_base)} ${first.base_unit} ${first.product_name}${turns}` : `Xuất ${alert.products.length} mặt hàng${turns}`;
}
