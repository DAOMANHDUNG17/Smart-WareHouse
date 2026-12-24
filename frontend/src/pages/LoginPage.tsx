import { useState } from 'react';
import { Alert, Button, Form, Input } from 'antd';
import { DatabaseOutlined, LockOutlined, UserOutlined } from '@ant-design/icons';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../auth/AuthProvider';
import { errorMessage } from '../lib/format';
import { ApiError } from '../lib/api';
import { LoadingScreen } from '../components/Common';
import { LoginScene3D } from '../components/LoginScene3D';

export function LoginPage() {
  const auth = useAuth(), location = useLocation();
  const [busy, setBusy] = useState(false), [error, setError] = useState<unknown>();
  const [waitUntil, setWaitUntil] = useState(0);
  const [form] = Form.useForm<{ email: string; password: string }>();
  const from = (location.state as { from?: string } | null)?.from;
  if (!auth.ready) return <LoadingScreen />;
  if (auth.user) return <Navigate replace to={from?.startsWith('/') && !from.startsWith('//') && !from.startsWith('/login') ? from : '/'} />;
  async function submit(values: { email: string; password: string }) {
    if (busy) return;
    if (Date.now() < waitUntil) { setError(new ApiError(429, 'TOO_MANY_REQUESTS', '', Math.ceil((waitUntil-Date.now())/1000))); return; }
    setBusy(true); setError(undefined);
    try { await auth.login(values.email, values.password); form.resetFields(['password']); }
    catch (failure) {
      setError(failure);
      if (failure instanceof ApiError && failure.status === 429) setWaitUntil(Date.now() + (failure.retryAfter ?? 900) * 1000);
    } finally { setBusy(false); form.resetFields(['password']); }
  }
  return <div className="login-page"><header className="login-header">
    <span className="brand"><span className="brand-icon"><DatabaseOutlined aria-hidden /></span><span className="brand-copy">Smart<span>Warehouse</span></span></span>
    <span className="login-tagline">Quản lý kho văn phòng phẩm</span>
  </header><main className="login-scene"><LoginScene3D /><div className="login-card"><h1>Đăng nhập</h1><p>Tiếp tục với tài khoản được cung cấp</p>
    {!!error && <Alert type="error" showIcon title={errorMessage(error)} className="login-alert" />}
    {!error && !!auth.error && <Alert type="warning" showIcon title={errorMessage(auth.error)} className="login-alert" />}
    <Form name="warehouse-login" form={form} layout="vertical" requiredMark={false} onFinish={values => { void submit(values); }} autoComplete="on" size="large">
      <Form.Item label="Email" name="email" rules={[{ required: true, type: 'email', message: 'Nhập email được cấp.' }]}><Input prefix={<UserOutlined aria-hidden />} type="email" autoComplete="username" maxLength={254} placeholder="Nhập email được cấp" /></Form.Item>
      <Form.Item label="Mật khẩu" name="password" rules={[{ required: true, message: 'Nhập mật khẩu.' }]}><Input.Password prefix={<LockOutlined aria-hidden />} autoComplete="current-password" placeholder="Nhập mật khẩu" maxLength={128} /></Form.Item>
      <Button aria-label="Đăng nhập" block type="primary" htmlType="submit" loading={busy}>Đăng nhập</Button>
    </Form>
  </div></main></div>;
}
