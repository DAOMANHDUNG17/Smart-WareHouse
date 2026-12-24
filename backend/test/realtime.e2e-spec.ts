import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { io } from 'socket.io-client';
import type { Socket } from 'socket.io-client';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/database/database.service';
import { JwtVerifierService } from '../src/auth/jwt-verifier.service';
import { RealtimeAdapter } from '../src/realtime/realtime.adapter';

describe('Realtime channel /api/realtime', () => {
  let app: INestApplication<App>;
  let url: string;
  let insertResult: Record<string, unknown>;
  const ids: Record<string, string> = {
    admin: '10000000-0000-4000-8000-000000000001', staff: '10000000-0000-4000-8000-000000000002', locked: '10000000-0000-4000-8000-000000000003',
  };
  const users: Record<string, Record<string, unknown>> = {
    [ids.admin]: { user_id: '1', auth_user_id: ids.admin, username: 'admin', display_name: 'Admin', role: 'ADMIN', is_active: true },
    [ids.staff]: { user_id: '2', auth_user_id: ids.staff, username: 'staff', display_name: 'Staff', role: 'STAFF', is_active: true },
    [ids.locked]: { user_id: '3', auth_user_id: ids.locked, username: 'locked', display_name: 'Locked', role: 'STAFF', is_active: false },
  };
  const query = jest.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.includes('INSERT INTO public.scan_points')) return [insertResult];
    if (sql.includes('auth_user_id')) return users[params.find(value => typeof value === 'string' && value in users) as string] ? [users[params.find(value => typeof value === 'string' && value in users) as string]] : [];
    return [];
  });
  const sockets: Socket[] = [];
  const connect = (token?: string) => {
    const socket = io(url, { path: '/api/realtime', transports: ['websocket'], reconnection: false, forceNew: true, auth: token ? { token } : {} });
    sockets.push(socket);
    return socket;
  };
  const once = <T>(socket: Socket, event: string) => new Promise<T>(resolve => { socket.once(event, resolve); });
  const connected = async (token: string) => { const socket = connect(token); await once(socket, 'connect'); return socket; };
  const createPoint = (token = 'admin') => request(app.getHttpServer()).post('/api/scan-points')
    .set('Authorization', `Bearer ${token}`).send({ scan_point_id: 'SCAN-03', point_name: 'Quầy quét số 3' });

  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseService).useValue({ query, transaction: (fn: (run: typeof query) => unknown) => fn(query) })
      .overrideProvider(JwtVerifierService).useValue({ verify: async (token: string) => { if (!ids[token]) throw new Error('invalid'); return ids[token]; } }).compile();
    app = module.createNestApplication(); app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    app.useWebSocketAdapter(new RealtimeAdapter(app, ['https://warehouse.example.test']));
    await app.listen(0, '127.0.0.1');
    url = (await app.getUrl()).replace('[::1]', '127.0.0.1');
  });
  beforeEach(() => { insertResult = { scan_point_id: 'SCAN-03', point_name: 'Quầy quét số 3', is_active: true, created_at: new Date(), id_exists: false, name_exists: false }; });
  afterEach(() => { sockets.splice(0).forEach(socket => socket.disconnect()); });
  afterAll(async () => { await app.close(); });

  it.each([undefined, 'forged', 'locked'])('refuses a socket with token %s', async token => {
    const error = await once<Error>(connect(token), 'connect_error');
    expect(error.message).toBe('UNAUTHORIZED');
  });

  it('announces a successful write; admin-only topics reach only ADMIN', async () => {
    const [admin, staff] = await Promise.all([connected('admin'), connected('staff')]);
    const received = Promise.all([once(admin, 'changed'), once(staff, 'changed')]);
    await createPoint().expect(201);
    expect(await received).toEqual([['scanPoints', 'audit'], ['scanPoints']]);
  });

  it('stays silent for reads, rejected writes and forbidden writes', async () => {
    const admin = await connected('admin');
    const heard: unknown[] = [];
    admin.on('changed', topics => heard.push(topics));
    await request(app.getHttpServer()).get('/api/scan-points').set('Authorization', 'Bearer admin').expect(200);
    insertResult = { scan_point_id: null, id_exists: true, name_exists: false };
    await createPoint().expect(409);
    await createPoint('staff').expect(403);
    await new Promise(resolve => setTimeout(resolve, 150));
    // The denied attempt is itself an audit entry, so ADMIN may hear 'audit' but never a data change.
    expect(heard.flat().filter(topic => topic !== 'audit')).toEqual([]);
  });

  it('allows only the configured browser origin', async () => {
    const probe = (origin: string) => fetch(`${url}/api/realtime/?EIO=4&transport=polling`, { headers: { Origin: origin } });
    expect((await probe('https://warehouse.example.test')).headers.get('access-control-allow-origin')).toBe('https://warehouse.example.test');
    expect((await probe('https://evil.example.test')).headers.get('access-control-allow-origin')).toBeNull();
  });
});
