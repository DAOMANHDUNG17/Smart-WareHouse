import { useCallback, useState } from 'react';
import { Alert, Button, Card, Drawer, Grid, InputNumber, Space, Switch, Table, Tag } from 'antd';
import { BulbOutlined, CalendarOutlined, CheckOutlined, ClockCircleOutlined, EyeOutlined } from '@ant-design/icons';
import { ErrorNotice, PageHeading, PanelTitle, RefreshButton, RowButton } from '../components/Common';
import { useMutation, useResource } from '../hooks/useResource';
import { amount, getRestock, paces, refreshInsight, updateRestock } from '../lib/ai-api';
import type { RestockChange, RestockItem } from '../lib/ai-api';
import { timestamp } from '../lib/format';
import { announce } from '../lib/realtime';
import { colors } from '../theme';

const signed = (percent: number) => `${percent > 0 ? '+' : '−'}${Math.abs(percent)}%`;

function WeekChart({ item, exclude }: { item: RestockItem; exclude: boolean }) {
  const weeks = item.weeks.slice(-12), forecast = item.adjusted_per_week, W = 500, base = 186;
  const top = Math.max(1, forecast, ...weeks.map(week => week.clean + week.suspect)) * 1.12;
  const x = (index: number) => 46 + index * 30, y = (value: number) => base - value / top * 160;
  const magnitude = 10 ** Math.floor(Math.log10(top / 5)), step = Math.max(1, [1, 2, 5, 10].map(m => m * magnitude).find(s => top / s <= 5)!);
  const suspect = weeks.some(week => week.suspect);
  return <div className="chart-wrap"><svg viewBox={`0 0 ${W} 220`} role="img" aria-label={`Lượng xuất ${item.product_name} ${weeks.length} tuần qua và dự báo 3 tuần tới`}>
    {Array.from({ length: Math.floor(top / step) + 1 }, (_, index) => index * step).map(value => <g key={value}><line x1="40" x2={W - 6} y1={y(value)} y2={y(value)} stroke={colors.border} /><text className="chart-label" x="34" y={y(value) + 4} textAnchor="end">{amount(value)}</text></g>)}
    {weeks.map((week, index) => { const slot = 12 - weeks.length + index; return <g key={slot}><rect x={x(slot)} width="20" y={y(week.clean)} height={base - y(week.clean)} rx="3" fill={colors.primary} />
      {week.suspect > 0 && <rect x={x(slot) + 0.75} width="18.5" y={y(week.clean + week.suspect)} height={Math.max(2, y(week.clean) - y(week.clean + week.suspect) - 2)} rx="3" fill={exclude ? 'none' : colors.warning} stroke={colors.warning} strokeWidth="1.5" strokeDasharray={exclude ? '4 3' : undefined} />}</g>; })}
    <line x1={x(12) - 5} x2={x(12) - 5} y1="16" y2={base} stroke={colors.control} strokeDasharray="4 4" />
    {[12, 13, 14].map(slot => <rect key={slot} x={x(slot)} width="20" y={y(forecast)} height={base - y(forecast)} rx="3" fill={colors.primary} fillOpacity=".3" />)}
    <text className="chart-label" x={x(12) - 11} y="206" textAnchor="end">7 ngày qua</text><text className="chart-label" x={x(14) + 20} y="206" textAnchor="end">3 tuần tới</text>
  </svg><div className="chart-legend"><span><i style={{ background: colors.primary }} />Đã xuất</span>{suspect && <span><i style={{ background: colors.warning }} />Nghi ngờ{exclude ? ' (đã loại)' : ' (đang tính vào)'}</span>}<span><i style={{ background: colors.primary, opacity: .3 }} />Dự báo</span></div></div>;
}

export default function AiRestockPage() {
  const [exclude, setExclude] = useState(true);
  const [id, setId] = useState<string>();
  const wide = Grid.useBreakpoint().lg;
  const { data, loading, error, reload } = useResource(useCallback(signal => getRestock(exclude, { signal }), [exclude]), { topics: ['ai', 'stock', 'products', 'units'] });
  const mutation = useMutation();
  const rows = data?.data ?? [], row = rows.find(item => item.product_id === id), event = data?.events[0];
  const saved = !!data?.saved;
  const change = (body: RestockChange, success: string, close = false) => mutation.run(() => updateRestock(row!.product_id, exclude, body), success, () => { if (close) setId(undefined); announce(['ai']); });
  const cover = row ? row.lead_days + 7 : 0, unit = row?.base_unit;
  return <div className="page-enter">
    <PageHeading title="Gợi ý nhập hàng" count={data && rows.filter(item => item.quantity > 0).length} description="Tính riêng cho từng mặt hàng từ lượng xuất 26 tuần gần nhất. Duyệt gợi ý không tự thay đổi tồn kho." action={<RefreshButton onClick={reload} loading={loading} />} />
    <ErrorNotice error={error} retry={reload} />
    {data && !saved && <Alert type="warning" showIcon style={{ marginBottom: 16 }} title="Chưa tạo bảng cho phần AI nên chưa lưu được thay đổi. Chạy docs/final/AI_MIGRATION.sql trên database." />}
    {data && (event || data.insight) && <Card className="content-card situation"><span className="stat-icon"><CalendarOutlined /></span><div>
      <h2>{event ? event.name : 'Phân tích tình huống'}</h2>
      <p>{data.insight?.summary ?? (data.external_ai ? 'Chưa có phân tích. Nhờ AI bên ngoài xem mặt hàng nào bị ảnh hưởng.' : 'Dự báo bên dưới vẫn dùng được. Để có thêm phân tích theo mùa, đặt AI_API_KEY trên máy chủ backend.')}</p>
      {data.insight && <p className="muted">{data.insight.model} · {timestamp(data.insight.created_at)}</p>}
      {data.external_ai && saved && event && <Button style={{ marginTop: 10 }} icon={<BulbOutlined />} loading={mutation.busy} onClick={() => { void mutation.run(refreshInsight, 'Đã phân tích xong.', () => announce(['ai'])); }}>{data.insight ? 'Phân tích lại' : 'Phân tích tình huống'}</Button>}
      <details><summary>AI bên ngoài nhận dữ liệu gì?</summary><p>Tên mặt hàng, đơn vị, lượng xuất trung bình mỗi tuần, số ngày đủ dùng, nhịp bán và lịch sự kiện. Không gửi tên nhân viên, tài khoản, IP hay từng giao dịch.</p></details></div></Card>}
    <Card className="content-card">
      <div className="table-toolbar"><Space><Switch checked={exclude} onChange={setExclude} aria-label="Loại giao dịch nghi ngờ khỏi dự báo" /><span>Loại giao dịch nghi ngờ khỏi dự báo</span></Space><span className="muted">{exclude ? 'Dự báo không tính các giao dịch đang bị cảnh báo' : 'Đang tính cả giao dịch nghi ngờ, gợi ý có thể bị đẩy cao'}</span></div>
      <Table<RestockItem> className="data-table" rowKey="product_id" size="middle" loading={loading} pagination={{ pageSize: 20, hideOnSinglePage: true }} dataSource={rows} scroll={{ x: 'max-content' }} locale={{ emptyText: 'Chưa có sản phẩm đang hoạt động' }} columns={[
        { title: 'Sản phẩm', dataIndex: 'product_name', render: (value: string, item) => <div className="cell-product"><strong>{value}</strong><small>{item.product_id}</small></div> },
        { title: 'Nhịp bán', dataIndex: 'pace', render: (value: RestockItem['pace'], item) => <div className="cell-product"><span>{paces[value]}</span>{value !== 'NONE' && <small>{item.active_days.toLocaleString('vi-VN')} ngày có xuất/tuần</small>}</div> },
        { title: 'Tồn hiện tại', dataIndex: 'stock', align: 'right', render: (value: number, item) => <span className="exact-number">{amount(value)}<small> {item.base_unit}</small></span> },
        { title: 'Dự báo mỗi tuần', dataIndex: 'adjusted_per_week', align: 'right', render: (value: number, item) => <span className="exact-number">{amount(value)}<small> {item.base_unit}</small></span> },
        { title: 'Đủ dùng', dataIndex: 'days_left', render: (value: number | null, item) => value === null ? <span className="muted">Chưa rõ</span> : <Tag color={item.urgent ? 'error' : item.quantity ? 'warning' : 'success'} icon={<ClockCircleOutlined />}>{value > 365 ? 'Hơn 1 năm' : `${value} ngày`}</Tag> },
        { title: 'Theo mùa', dataIndex: 'advice', render: (_, item) => item.applied ? <Tag color="purple">Đã tính {signed(item.applied.percent)}</Tag> : item.advice ? <Tag>Đề xuất {signed(item.advice.percent)}</Tag> : <span className="muted">Không đổi</span> },
        { title: 'Nên nhập', dataIndex: 'quantity', align: 'right', render: (value: number, item) => value ? <div className="cell-product" style={{ alignItems: 'flex-end' }}><strong>{amount(value)} {item.base_unit}</strong>{item.pack.factor > 1 && <small>{item.packs} {item.pack.name}</small>}</div> : <span className="muted">Chưa cần</span> },
        { title: 'Thao tác', key: 'actions', fixed: wide ? 'end' : undefined, render: (_, item) => <Space>{item.approved && <Tag color="success" icon={<CheckOutlined />}>Đã duyệt {amount(item.approved.quantity)}</Tag>}<RowButton icon={<EyeOutlined />} onClick={() => setId(item.product_id)}>Xem dự báo</RowButton></Space> },
      ]} />
    </Card>
    <Drawer title={row?.product_name} open={!!row} onClose={() => setId(undefined)} size={600}>{row && <>
      <PanelTitle title="Lượng xuất theo tuần" description={`Đơn vị: ${unit}`} />
      <WeekChart item={row} exclude={exclude} />
      {!row.enough_history && <Alert type="info" showIcon title={row.weeks.length ? `Mới có ${row.weeks.length} tuần lịch sử nên dự báo còn kém tin cậy.` : 'Chưa có lượt xuất nào để dự báo.'} />}
      {(row.advice || row.applied) && <div className="advice ai-note"><strong><BulbOutlined /> AI phân tích tình huống</strong>{row.advice && <p>{row.advice.reason}</p>}
        <div className="ai-apply"><span>{row.applied ? `Đã tính ${signed(row.applied.percent)} cho ${row.applied.event}. Nếu bỏ, nên nhập ${amount(row.quantity_without_adjustment)} ${unit}.`
          : `Đề xuất ${signed(row.advice!.percent)} cho ${row.advice!.event}: nên nhập ${amount(row.advice!.quantity)} thay vì ${amount(row.quantity)} ${unit}.`}</span>
          <Button disabled={mutation.busy || !saved} onClick={() => { void change({ apply_advice: !row.applied }, row.applied ? 'Đã bỏ mức điều chỉnh.' : 'Đã áp dụng đề xuất.'); }}>{row.applied ? 'Bỏ điều chỉnh' : `Áp dụng ${signed(row.advice!.percent)}`}</Button></div></div>}
      <h3>Cách tính</h3>
      <table className="calc"><tbody>
        <tr><td>Thời gian chờ hàng<small>nhấn Enter để lưu</small></td><td><InputNumber key={`${row.product_id}-${row.lead_days}`} aria-label="Thời gian chờ hàng" min={1} max={60} precision={0} defaultValue={row.lead_days} disabled={mutation.busy || !saved} suffix="ngày" style={{ width: 120 }}
          onPressEnter={press => (press.target as HTMLInputElement).blur()} onBlur={blur => { const days = Math.min(60, Number.parseInt(blur.target.value, 10)); if (days >= 1 && days !== row.lead_days) void change({ lead_days: days }, 'Đã lưu thời gian chờ hàng.'); }} /></td></tr>
        <tr><td>Nhu cầu trong {cover} ngày<small>chờ hàng + 7 ngày tới lần xem lại</small></td><td>{amount(row.per_week * cover / 7)} {unit}</td></tr>
        {row.applied && <tr><td>Điều chỉnh theo mùa<small>{signed(row.applied.percent)}, theo đề xuất của AI</small></td><td>{row.applied.percent > 0 ? '+' : '−'} {amount(Math.abs(row.adjusted_per_week - row.per_week) * cover / 7)} {unit}</td></tr>}
        <tr><td>Cộng tồn an toàn</td><td>+ {amount(row.safety)} {unit}</td></tr>
        <tr><td>Trừ tồn hiện tại</td><td>− {amount(row.stock)} {unit}</td></tr>
        <tr className="total"><td>Nên nhập{row.pack.factor > 1 && <small>làm tròn lên theo {row.pack.name} {amount(row.pack.factor)} {unit}</small>}</td><td>{amount(row.quantity)} {unit}</td></tr>
      </tbody></table>
      {row.quantity_other_filter !== row.quantity && <div className="advice"><strong>{exclude ? 'AI đã loại giao dịch nghi ngờ' : 'Đang tính cả giao dịch nghi ngờ'}</strong><p>{exclude ? `Nếu tính cả chúng, gợi ý sẽ là ${amount(row.quantity_other_filter)} ${unit}.` : `Nếu loại chúng, gợi ý là ${amount(row.quantity_other_filter)} ${unit}.`}</p></div>}
      {row.approved && <p className="muted" style={{ marginTop: 16 }}>Đã duyệt {amount(row.approved.quantity)} {unit} · {row.approved.by} · {timestamp(row.approved.at)}</p>}
      <div className="modal-actions"><Button onClick={() => setId(undefined)}>Để sau</Button><Button type="primary" icon={<CheckOutlined />} disabled={!row.quantity || !saved || mutation.busy} onClick={() => { void change({ approve: true }, 'Đã duyệt gợi ý.', true); }}>Duyệt gợi ý</Button></div>
    </>}</Drawer>
  </div>;
}
