import { useEffect, useState } from 'react';
import { Avatar, Breadcrumb, Button, Drawer, Dropdown, Layout, Menu, Space, Tooltip } from 'antd';
import { AppstoreOutlined, ArrowRightOutlined, HomeOutlined, DatabaseOutlined, DownOutlined,
  EnvironmentOutlined, HistoryOutlined, LeftOutlined, LogoutOutlined, MenuUnfoldOutlined, ReloadOutlined, RightOutlined,
  ScanOutlined, SettingOutlined, TeamOutlined, AuditOutlined, AlertOutlined, ShoppingCartOutlined } from '@ant-design/icons';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { useMutation } from '../hooks/useResource';
import { roleLabels } from '../lib/format';
import { errorMessage } from '../lib/format';
import { useAssignedScanPoints } from '../hooks/useAssignedScanPoints';
import { AssignedScanPointsProvider } from '../components/AssignedScanPointsProvider';
import { ConnectionBanner } from '../components/ConnectionBanner';
import { startRealtime } from '../lib/realtime';

const COLLAPSE_KEY = 'sw-sidebar-collapsed';
function readCollapsed() { try { return localStorage.getItem(COLLAPSE_KEY) === '1'; } catch { return false; } }

export function AppLayout() {
  const { user, refresh } = useAuth();
  // Re-read the profile when an ADMIN changes this account, so new permissions or a lock apply at once.
  useEffect(() => startRealtime(() => { void refresh(); }), [user?.user_id, user?.role, refresh]);
  return <AssignedScanPointsProvider><AppLayoutContent /></AssignedScanPointsProvider>;
}

function AppLayoutContent() {
  const { user, logout } = useAuth();
  const assignment = useAssignedScanPoints();
  const ambiguous = assignment.staff && assignment.points.length > 1;
  const pointLabel = assignment.loading ? 'Đang tải điểm quét…' : assignment.error ? 'Chưa tải được điểm quét'
    : ambiguous ? 'Phân công chưa hợp lệ' : assignment.points.length ? assignment.points.map(point => point.scan_point_id).join(', ') : 'Chưa gán điểm quét';
  const pointTooltip = assignment.error ? errorMessage(assignment.error) : ambiguous ? 'Tài khoản STAFF có nhiều điểm quét active. Liên hệ ADMIN để xử lý.'
    : assignment.points.length ? <div>{assignment.points.map(point => <div key={point.scan_point_id}>{point.scan_point_id} — {point.point_name}</div>)}</div>
      : assignment.loading ? 'Đang tải điểm quét được cấp từ backend.' : 'Tài khoản chưa được cấp điểm quét đang hoạt động.';
  const location = useLocation(), navigate = useNavigate();
  const [drawer, setDrawer] = useState(false);
  const mutation = useMutation();
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const admin = user?.role === 'ADMIN';
  const canMove = admin || user?.role === 'STAFF';
  const groups = [
    { label: 'Tổng quan', items: [{ key: '/', icon: <HomeOutlined />, label: 'Trang chủ' }] },
    { label: 'Kho hàng', items: [
      { key: '/products', icon: <AppstoreOutlined />, label: 'Sản phẩm & đơn vị' },
      { key: '/inventory', icon: <DatabaseOutlined />, label: 'Tồn kho' },
    ] },
    { label: 'Vận hành', items: [
      ...(canMove ? [{ key: '/stock-movement', icon: <ScanOutlined />, label: 'Nhập / xuất kho' }] : []),
      { key: '/transactions', icon: <HistoryOutlined />, label: 'Lịch sử giao dịch' },
    ] },
    ...(admin ? [{ label: 'Trợ lý AI', items: [
      { key: '/ai-alerts', icon: <AlertOutlined />, label: 'Cảnh báo bất thường' },
      { key: '/ai-restock', icon: <ShoppingCartOutlined />, label: 'Gợi ý nhập hàng' },
    ] }] : []),
    ...(admin ? [{ label: 'Quản trị', items: [
      { key: '/scan-points', icon: <EnvironmentOutlined />, label: 'Quản lý điểm quét' },
      { key: '/users', icon: <TeamOutlined />, label: 'Quản lý người dùng' },
      { key: '/audit-logs', icon: <AuditOutlined />, label: 'Nhật ký hệ thống' },
    ] }] : []),
  ];
  const menu = groups.flatMap(group => group.items);
  const selected = menu.find(item => item.key === '/' ? location.pathname === '/' : location.pathname.startsWith(item.key));
  const grouped = groups.map(group => ({ type: 'group' as const, key: group.label, label: group.label, children: group.items }));
  // Collapsed keeps only the icons: group titles would be cut off.
  const navigation = (iconsOnly: boolean) => <nav className="sidebar-inner" aria-label="Điều hướng chính">
    <Menu theme="light" mode="inline" selectedKeys={selected ? [selected.key] : []} items={iconsOnly ? menu : grouped}
      onClick={({ key }) => { navigate(key); setDrawer(false); }} />
  </nav>;
  function toggleSidebar() {
    const next = !collapsed;
    setCollapsed(next);
    try { localStorage.setItem(COLLAPSE_KEY, next ? '1' : '0'); } catch { /* The choice just won't survive a reload. */ }
  }
  return <Layout className="app-shell">
    <a href="#main-content" className="skip-link">Đến nội dung chính</a>
    <header className="topbar">
      <div className="topbar-left">
        <Button className="mobile-menu-button" type="text" icon={<MenuUnfoldOutlined />} aria-label="Mở menu" onClick={() => setDrawer(true)} />
        <Link to="/" className="brand" aria-label="Smart Warehouse — Trang chủ">
          <span className="brand-icon"><DatabaseOutlined /></span><span className="brand-copy">Smart<span>Warehouse</span></span>
        </Link>
      </div>
      <Space className="topbar-right" size={16}>
        <Tooltip title={pointTooltip}>
          <span className="station-status" role="status" aria-live="polite" aria-busy={assignment.loading} aria-label={`Điểm quét được phân công: ${pointLabel}`}>
            <EnvironmentOutlined aria-hidden="true" />
            <span className="station-status-copy"><small>{assignment.points.length > 1 && !ambiguous ? 'Điểm quét được cấp' : 'Điểm quét'}</small><strong>{pointLabel}</strong></span>
            {!!assignment.error && <Button type="text" size="small" icon={<ReloadOutlined />} aria-label="Tải lại điểm quét được phân công" onClick={assignment.reload} />}
          </span>
        </Tooltip>
        {/* Position this menu locally so pending popup alignment cannot hide account access. */}
        <span className="account-menu-anchor"><Dropdown trigger={['click']} placement="bottomRight" transitionName=""
          getPopupContainer={trigger => trigger.parentElement!}
          styles={{ root: { position: 'absolute', top: 'calc(100% + 4px)', right: 0, bottom: 'auto', left: 'auto' } }} menu={{ items: [
          { key: 'identity', label: <span className="account-menu-identity"><strong>Thông tin tài khoản</strong><small>{user?.display_name} · {user && roleLabels[user.role]}</small></span>, disabled: true },
          { key: 'settings', label: 'Cài đặt', icon: <SettingOutlined aria-hidden="true" />, disabled: mutation.busy },
          { type: 'divider' },
          { key: 'logout', label: 'Đăng xuất', icon: <LogoutOutlined />, disabled: mutation.busy },
        ], onClick: ({ key }) => { if (key === 'settings') navigate('/settings'); if (key === 'logout') void mutation.run(logout, 'Đã đăng xuất.', () => navigate('/login')); } }}>
          <Button type="text" className="profile-button" aria-label="Menu tài khoản"><Avatar className="user-avatar">{user?.display_name.slice(0,1).toUpperCase()}</Avatar><span className="profile-copy"><strong>{user?.display_name}</strong><small>{user && roleLabels[user.role]}</small></span><DownOutlined /></Button>
        </Dropdown></span>
      </Space>
    </header>
    <Drawer open={drawer} onClose={() => setDrawer(false)} placement="left" size={288} className="mobile-nav" styles={{ body: { padding: 0 } }} title="Điều hướng">{navigation(false)}</Drawer>
    <Layout className="workspace">
      <Layout.Sider width={256} collapsedWidth={80} collapsible collapsed={collapsed} trigger={null} className="desktop-sidebar" theme="light">
        {navigation(collapsed)}
        <Tooltip title={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'} placement="right">
          <Button className="sidebar-toggle" shape="circle" size="small" aria-label={collapsed ? 'Mở rộng menu' : 'Thu gọn menu'}
            icon={collapsed ? <RightOutlined /> : <LeftOutlined />} onClick={toggleSidebar} />
        </Tooltip>
      </Layout.Sider>
      <Layout className="workspace-layout">
        <main id="main-content" className="main-content" tabIndex={-1}>
          {selected?.key !== '/' && <Breadcrumb className="page-trail" items={[
            { title: <Link to="/"><HomeOutlined /> Trang chủ</Link> }, { title: location.pathname === '/settings' ? 'Cài đặt tài khoản' : selected?.label ?? 'Hệ thống' },
          ]} />}
          <ConnectionBanner /><Outlet />
        </main>
        <footer className="app-footer"><span>Smart Warehouse</span><span>Quản lý kho văn phòng phẩm</span><Link to="/transactions">Lịch sử hoạt động <ArrowRightOutlined /></Link></footer>
      </Layout>
    </Layout>
  </Layout>;
}
