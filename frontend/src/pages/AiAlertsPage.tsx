import { useCallback, useState } from 'react';
import { Alert, Button, Card, Drawer, Progress, Segmented, Table, Tag, Timeline } from 'antd';
import { CheckOutlined, CloseOutlined, EyeOutlined, FileSearchOutlined } from '@ant-design/icons';
import { ErrorNotice, PageHeading, RefreshButton, RowButton } from '../components/Common';
import { RiskScore, riskColor } from '../components/RiskScore';
import { useMutation, useResource } from '../hooks/useResource';
import { alertKinds, alertStatuses, alertSummary, amount, getAiAlerts, reviewAiAlert } from '../lib/ai-api';
import type { AiAlert, AlertStatus } from '../lib/ai-api';
import { timestamp } from '../lib/format';
import { announce } from '../lib/realtime';

const keyOf = (row: AiAlert) => row.alert_id ?? row.transaction_ids[0]!;
const SHOWN = 8;
export default function AiAlertsPage() {
  const [tab, setTab] = useState<'NEW' | 'DONE' | 'ALL'>('NEW');
  const [key, setKey] = useState<string>();
  const { data, loading, error, reload } = useResource(useCallback(signal => getAiAlerts({ signal }), []), { topics: ['ai'] });
  const mutation = useMutation();
  const all = data?.data ?? [], row = all.find(alert => keyOf(alert) === key);
  const rows = all.filter(alert => tab === 'ALL' || (tab === 'NEW') === (alert.status === 'NEW'));
  const act = (status: AlertStatus, success: string) => mutation.run(() => reviewAiAlert(row!.alert_id!, status), success, () => { setKey(undefined); announce(['ai']); });
  return <div className="page-enter">
    <PageHeading title="Cảnh báo bất thường" count={data && rows.length} description="AI so mỗi lượt xuất kho với thói quen trước đây. Cảnh báo không tự khóa tài khoản hay chặn giao dịch." action={<RefreshButton onClick={reload} loading={loading} />} />
    <ErrorNotice error={error} retry={reload} />
    {data && !data.status.saved && <Alert type="warning" showIcon style={{ marginBottom: 16 }} title="Chưa tạo bảng cho phần AI nên chưa lưu được kết quả xem xét. Chạy docs/final/AI_MIGRATION.sql trên database." />}
    {data && !data.status.trained && <Alert type="info" showIcon style={{ marginBottom: 16 }} title={`Mới có ${amount(data.status.movements)} lượt xuất trong 180 ngày, nên hiện chỉ dùng luật cố định. Mô hình tự học bắt đầu chạy từ 300 lượt.`} />}
    <Card className="content-card">
      <div className="table-toolbar"><Segmented value={tab} onChange={setTab} options={[{ value: 'NEW', label: `Chưa xem (${all.filter(alert => alert.status === 'NEW').length})` }, { value: 'DONE', label: 'Đã xử lý' }, { value: 'ALL', label: 'Tất cả' }]} />
        {data && <span className="muted">Phân tích lúc {timestamp(data.status.analyzed_at)}</span>}</div>
      <Table<AiAlert> className="data-table" rowKey={keyOf} size="middle" loading={loading} pagination={{ pageSize: 20, hideOnSinglePage: true }} dataSource={rows} scroll={{ x: 'max-content' }} locale={{ emptyText: 'Không có cảnh báo nào ở mục này' }} columns={[
        { title: 'Rủi ro', dataIndex: 'risk', width: 100, render: (value: number) => <RiskScore value={value} /> },
        { title: 'Dấu hiệu', dataIndex: 'kind', render: (_, alert) => <div className="cell-product" style={{ maxWidth: 340 }}><strong>{alertKinds[alert.kind].label}</strong><small>{alertSummary(alert)}</small></div> },
        { title: 'Người thực hiện', dataIndex: 'display_name', render: (_, alert) => <div className="cell-product"><span>{alert.display_name ?? alert.username ?? `#${alert.user_id}`}</span><small>{alert.username}</small></div> },
        { title: 'Thời gian (UTC+7)', dataIndex: 'last_at', render: timestamp },
        { title: 'Trạng thái', dataIndex: 'status', render: (value: AlertStatus) => <Tag color={alertStatuses[value].color}>{alertStatuses[value].label}</Tag> },
        { title: 'Thao tác', key: 'actions', render: (_, alert) => <RowButton icon={<EyeOutlined />} onClick={() => setKey(keyOf(alert))}>Xem lý do</RowButton> },
      ]} />
    </Card>
    <Drawer title={row && alertKinds[row.kind].label} open={!!row} onClose={() => setKey(undefined)} size={560}>{row && <>
      <div className="risk-head"><Progress type="dashboard" size={112} percent={row.risk} strokeColor={riskColor(row.risk)} format={value => <span className="risk-num">{value}<small>rủi ro</small></span>} />
        <div><h3>{alertSummary(row)}</h3><p className="muted">{row.display_name ?? row.username} · {timestamp(row.last_at)}</p><Tag color={alertStatuses[row.status].color}>{alertStatuses[row.status].label}</Tag></div></div>
      <h3>Vì sao AI cảnh báo</h3>
      <ul className="reasons">{row.reasons.map(reason => <li key={reason.code}><div><strong>{reason.text}</strong><small>{reason.usual}</small></div><Progress percent={reason.weight} showInfo={false} strokeColor={riskColor(row.risk)} size="small" /></li>)}</ul>
      <h3>Các lượt xuất liên quan</h3>
      <Timeline items={[...row.movements.slice(0, SHOWN).map(move => { const product = row.products.find(item => item.product_id === move.product_id);
        return { color: 'gray', content: <><strong>{timestamp(move.at)}</strong> · {amount(move.quantity)} {product?.base_unit} {product?.product_name} · {move.point_name}</> }; }),
        ...(row.movements.length > SHOWN ? [{ color: 'gray', content: `và ${row.movements.length - SHOWN} lượt khác` }] : [])]} />
      <div className="advice"><strong>{row.status === 'NEW' ? 'Nên làm tiếp' : 'Đã xem xét'}</strong><p>{row.status === 'NEW' || !row.reviewed_at ? alertKinds[row.kind].advice : `${row.reviewed_by ?? 'Quản trị viên'} · ${timestamp(row.reviewed_at)}`}</p></div>
      {row.alert_id && (row.status === 'NEW' ? <div className="modal-actions">
        <Button icon={<CloseOutlined />} disabled={mutation.busy} onClick={() => { void act('FALSE_ALARM', 'Đã ghi nhận báo nhầm.'); }}>Báo nhầm</Button>
        <Button icon={<FileSearchOutlined />} disabled={mutation.busy} onClick={() => { void act('COUNT', 'Đã chuyển sang chờ kiểm kê.'); }}>Cần kiểm kê</Button>
        <Button type="primary" icon={<CheckOutlined />} disabled={mutation.busy} onClick={() => { void act('CONFIRMED', 'Đã xác nhận bất thường.'); }}>Đúng là bất thường</Button></div>
        : <div className="modal-actions"><Button disabled={mutation.busy} onClick={() => { void act('NEW', 'Đã mở lại cảnh báo.'); }}>Mở lại</Button></div>)}
    </>}</Drawer>
  </div>;
}
