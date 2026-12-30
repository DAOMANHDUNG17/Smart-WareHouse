import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { DatabaseService } from '../src/database/database.service';
import { JwtVerifierService } from '../src/auth/jwt-verifier.service';
import { SupabaseAdminService } from '../src/users/supabase-admin.service';

describe('AI endpoints (isolated doubles, tables not created yet)', () => {
  let app: INestApplication<App>;
  let role = 'ADMIN';
  const authId = '10000000-0000-4000-8000-000000000001';
  const query = jest.fn(async (sql: string) => {
    if (sql.includes('WHERE auth_user_id')) return [{ user_id: '1', auth_user_id: authId, username: 'admin', display_name: 'Quản trị', role, is_active: true }];
    if (sql.includes('JOIN public.inventory')) return [{ product_id: 'A4', product_name: 'Giấy A4', base_unit: 'ram', stock: '3' }];
    return [];
  });
  beforeAll(async () => {
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseService).useValue({ query, relationExists: async () => false, transaction: (fn: (run: typeof query) => unknown) => fn(query) })
      .overrideProvider(JwtVerifierService).useValue({ verify: async () => authId })
      .overrideProvider(SupabaseAdminService).useValue({ create: jest.fn(), remove: jest.fn() }).compile();
    app = module.createNestApplication(); app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });
  afterAll(async () => { await app.close(); });
  const http = () => request(app.getHttpServer());
  const auth = (r: request.Test) => r.set('Authorization', 'Bearer fixture');

  it('is for ADMIN only', async () => {
    await http().get('/api/ai/alerts').expect(401);
    for (const other of ['STAFF', 'VIEWER']) {
      role = other;
      await auth(http().get('/api/ai/alerts')).expect(403);
      await auth(http().get('/api/ai/restock')).expect(403);
      await auth(http().post('/api/ai/insight')).expect(403);
    }
    role = 'ADMIN';
  });
  it('still shows results before the migration has run, but refuses to save', async () => {
    expect((await auth(http().get('/api/ai/alerts')).expect(200)).body).toMatchObject({ data: [], status: { saved: false, trained: false } });
    expect((await auth(http().get('/api/ai/restock')).expect(200)).body).toMatchObject({ saved: false, data: [{ product_id: 'A4', stock: 3, lead_days: 7, quantity: 0 }] });
    const refused = await auth(http().patch('/api/ai/alerts/1')).send({ status: 'CONFIRMED' }).expect(503);
    expect(refused.body.message).toContain('AI_MIGRATION.sql');
  });
  it('rejects invalid input, including a percentage chosen by the browser', async () => {
    await auth(http().patch('/api/ai/alerts/1')).send({ status: 'DELETED' }).expect(400);
    await auth(http().patch('/api/ai/alerts/abc')).send({ status: 'NEW' }).expect(400);
    await auth(http().patch('/api/ai/restock/A4')).send({ lead_days: 0 }).expect(400);
    await auth(http().patch('/api/ai/restock/A4')).send({ adjust_percent: 500 }).expect(400);
    await auth(http().patch('/api/ai/restock/A4')).send({}).expect(400);
    await auth(http().get('/api/ai/restock?exclude_suspects=maybe')).expect(400);
  });
});
