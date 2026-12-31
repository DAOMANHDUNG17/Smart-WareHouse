import { useCallback } from 'react';
import { Card, Table, Tag } from 'antd';
import { ArrowRightOutlined } from '@ant-design/icons';
import { Link } from 'react-router-dom';
import { useResource } from '../hooks/useResource';
import { alertKinds, amount, getAiAlerts, getRestock, paces } from '../lib/ai-api';
import { timestamp } from '../lib/format';
import { PanelTitle } from './Common';
import { RiskScore } from './RiskScore';

/** Two short lists on the home page. Stays out of the way when the AI part is unavailable: the home page works without it. */
export function AiOverview() {
  const alerts = useResource(useCallback(signal => getAiAlerts({ signal }), []), { topics: ['ai'] });
  const restock = useResource(useCallback(signal => getRestock(true, { signal }), []), { topics: ['ai', 'stock', 'products', 'units'] });
  if (!alerts.data && !restock.data) return null;
  const open = alerts.data?.data.filter(row => row.status === 'NEW') ?? [];
  const buy = restock.data?.data.filter(row => row.quantity > 0 && !row.approved) ?? [];
  return <div className="ai-grid">
    {alerts.data && <Card className="content-card"><PanelTitle title={`Cảnh báo cần xem (${open.length})`} description="AI chỉ báo, quản trị viên quyết định" extra={<Link to="/ai-alerts">Xem tất cả <ArrowRightOutlined /></Link>} />
      <Table rowKey={row => row.transaction_ids[0]!} pagination={false} dataSource={open.slice(0, 5)} scroll={{ x: 'max-content' }} locale={{ emptyText: 'Không có cảnh báo mới' }} columns={[
        { title: 'Rủi ro', dataIndex: 'risk', width: 90, render: (value: number) => <RiskScore value={value} /> },
        { title: 'Dấu hiệu', dataIndex: 'kind', render: (_, row) => <div className="cell-product"><strong>{alertKinds[row.kind].label}</strong><small>{row.display_name ?? row.username} · {timestamp(row.last_at)}</small></div> },
      ]} /></Card>}
    {restock.data && <Card className="content-card"><PanelTitle title={`Nên nhập hàng (${buy.length})`} description="Theo dự báo lượng xuất và thời gian chờ hàng" extra={<Link to="/ai-restock">Xem tất cả <ArrowRightOutlined /></Link>} />
      <Table rowKey="product_id" pagination={false} dataSource={buy.slice(0, 5)} scroll={{ x: 'max-content' }} locale={{ emptyText: 'Chưa cần nhập thêm' }} columns={[
        { title: 'Sản phẩm', dataIndex: 'product_name', render: (value: string, row) => <div className="cell-product"><strong>{value}</strong><small>{paces[row.pace]} · còn {amount(row.stock)} {row.base_unit}, đủ khoảng {row.days_left} ngày</small></div> },
        { title: 'Nên nhập', dataIndex: 'quantity', align: 'right', render: (value: number, row) => <Tag color={row.urgent ? 'error' : 'warning'}>{amount(value)} {row.base_unit}</Tag> },
      ]} /></Card>}
  </div>;
}
