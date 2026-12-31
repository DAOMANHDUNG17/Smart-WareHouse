import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import postgres from 'postgres';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { AiService } from '../src/ai/ai.service';
import { AdvisorService } from '../src/ai/advisor.service';
import { DatabaseService } from '../src/database/database.service';
import { JwtVerifierService } from '../src/auth/jwt-verifier.service';

const qaUrl = process.env.QA_AI_DATABASE_URL;
const describePostgres = qaUrl ? describe : describe.skip;
const authId = '00000000-0000-4000-8000-000000000001';

describePostgres('AI with isolated PostgreSQL', () => {
  let app: INestApplication<App>;
  let sql: ReturnType<typeof postgres>;
  const advise = jest.fn();
  beforeAll(async () => {
    const parsed = new URL(qaUrl!);
    if (parsed.hostname !== '127.0.0.1' || parsed.port !== '55432' || parsed.pathname !== '/qa_ai') throw new Error('Isolated qa_ai database required');
    sql = postgres(qaUrl!, { onnotice: () => undefined });
    await sql.unsafe(`
      DROP TABLE IF EXISTS ai_alerts,ai_restock,ai_insights,stock_transactions,inventory,product_units,scan_points,users,products CASCADE;
      CREATE TABLE products(product_id varchar(20) PRIMARY KEY, product_name varchar(150), base_unit varchar(30), is_active boolean);
      CREATE TABLE product_units(product_unit_id bigint PRIMARY KEY, product_id varchar(20), unit_name varchar(30), conversion_factor integer);
      CREATE TABLE scan_points(scan_point_id varchar(20) PRIMARY KEY, point_name varchar(100));
      CREATE TABLE users(user_id bigint PRIMARY KEY,auth_user_id uuid,username varchar(50),display_name varchar(120),role varchar(20),is_active boolean);
      CREATE TABLE inventory(product_id varchar(20) PRIMARY KEY,quantity_base bigint);
      CREATE TABLE stock_transactions(transaction_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id varchar(20),scan_point_id varchar(20),user_id bigint,movement_type varchar(3),quantity_base bigint,created_at timestamptz);
      INSERT INTO users VALUES(1,'${authId}','qa','QA Operator','ADMIN',true);
      INSERT INTO products VALUES('A4','Giấy A4','ram',true),('OLD','Hàng cũ','cái',false);
      INSERT INTO product_units VALUES(1,'A4','ram',1),(2,'A4','thùng',5);
      INSERT INTO scan_points VALUES('S1','Cổng 1');
      INSERT INTO inventory VALUES('A4',30),('OLD',0);
      INSERT INTO stock_transactions(product_id,scan_point_id,user_id,movement_type,quantity_base,created_at)
        SELECT 'A4','S1',1,'OUT',8,((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - d + time '10:00') AT TIME ZONE 'Asia/Ho_Chi_Minh' FROM generate_series(1,84) d;
      INSERT INTO stock_transactions(product_id,scan_point_id,user_id,movement_type,quantity_base,created_at)
        VALUES('A4','S1',1,'OUT',400,((now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date - 1 + time '14:00') AT TIME ZONE 'Asia/Ho_Chi_Minh');
    `);
    const migration = readFileSync(resolve(process.cwd(), '../docs/final/AI_MIGRATION.sql'), 'utf8');
    await sql.unsafe(migration); await sql.unsafe(migration); // running it twice must be safe
    const run = (client: { unsafe: typeof sql.unsafe }) => (text: string, params: (string | number | boolean | null)[] = []) => client.unsafe(text, params);
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DatabaseService).useValue({ query: run(sql), relationExists: async (name: string) => (await sql`SELECT to_regclass(${name}) IS NOT NULL AS ok`)[0]!.ok,
        transaction: (fn: (query: ReturnType<typeof run>) => Promise<unknown>) => sql.begin(tx => fn(run(tx as unknown as typeof sql))) })
      .overrideProvider(AdvisorService).useValue({ enabled: true, advise })
      .overrideProvider(JwtVerifierService).useValue({ verify: async () => authId }).compile();
    app = module.createNestApplication(); app.setGlobalPrefix('api');
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
    await app.init();
  });
  afterAll(async () => { await app?.close(); await sql?.end(); });
  const auth = (r: request.Test) => r.set('Authorization', 'Bearer fixture');
  const get = (path: string) => auth(request(app.getHttpServer()).get(`/api/ai/${path}`)).expect(200).then(response => response.body);
  const patch = (path: string, body: object) => auth(request(app.getHttpServer()).patch(`/api/ai/${path}`)).send(body);
  /** Analyses again without waiting for the pause between runs. */
  const analyzeAgain = async () => { (app.get(AiService) as unknown as { last?: object }).last = undefined; return get('alerts'); };

  it('stores one alert and never repeats it after a review', async () => {
    const [alert] = (await get('alerts')).data;
    expect(alert).toMatchObject({ kind: 'LARGE', status: 'NEW', quantity_base: 400, products: [{ product_name: 'Giấy A4' }], movements: [{ quantity: 400, point_name: 'Cổng 1' }] });
    await patch(`alerts/${alert.alert_id}`, { status: 'CONFIRMED' }).expect(200);
    const again = await analyzeAgain();
    expect(again.data).toMatchObject([{ status: 'CONFIRMED', reviewed_by: 'QA Operator' }]);
    await patch('alerts/999', { status: 'NEW' }).expect(404);
  });
  it('leaves the suspicious movement out of the forecast until it is cleared', async () => {
    const [clean] = (await get('restock')).data, [raw] = (await get('restock?exclude_suspects=false')).data;
    // 8 a day; the latest window holds six or seven sales depending on the time of day.
    expect(clean.per_week).toBeGreaterThan(50); expect(clean.per_week).toBeLessThan(60);
    expect(raw.quantity).toBeGreaterThan(clean.quantity);
    expect(clean.quantity_other_filter).toBe(raw.quantity);
    expect(clean.pack).toEqual({ name: 'thùng', factor: 5 });
    const { alert_id } = (await get('alerts')).data[0];
    await patch(`alerts/${alert_id}`, { status: 'FALSE_ALARM' }).expect(200);
    expect((await get('restock')).data[0].quantity).toBe(raw.quantity);
    await patch(`alerts/${alert_id}`, { status: 'CONFIRMED' }).expect(200);
  });
  it('stores the advice together with the model that answered', async () => {
    advise.mockResolvedValue({ model: 'backup-model', advice: { summary: 'Giấy trước', items: {} } });
    // Seasons come from the calendar, so this only runs when one is near.
    const season = (await get('restock')).events.length > 0;
    await auth(request(app.getHttpServer()).post('/api/ai/insight')).expect(season ? 200 : 409);
    if (season) expect((await get('restock')).insight).toMatchObject({ summary: 'Giấy trước', model: 'backup-model' });
    await sql`DELETE FROM ai_insights`;
  });
  it('saves lead time, the stored advice and an approval computed by the server', async () => {
    const before = (await get('restock')).data[0].quantity;
    await patch('restock/A4', { apply_advice: true }).expect(409);
    const until = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    await sql`INSERT INTO ai_insights VALUES (1, now(), 'fixture-model', ${sql.json({ summary: 'Giấy trước', items: { A4: { percent: 25, event: 'Mùa thi', until, reason: 'In đề' } } })})`;
    const applied = (await patch('restock/A4', { apply_advice: true }).expect(200)).body.data;
    expect(applied).toMatchObject({ applied: { percent: 25, event: 'Mùa thi' }, quantity_without_adjustment: before });
    expect(applied.quantity).toBeGreaterThan(before);
    const slower = (await patch('restock/A4', { lead_days: 14 }).expect(200)).body.data;
    expect(slower.quantity).toBeGreaterThan(applied.quantity);
    expect((await patch('restock/A4', { approve: true }).expect(200)).body.data.approved).toMatchObject({ quantity: slower.quantity, by: 'QA Operator' });
    await sql`UPDATE ai_restock SET adjust_until = current_date - 2`;
    expect((await get('restock')).data[0].applied).toBeNull();
    await patch('restock/OLD', { lead_days: 5 }).expect(404);
    expect((await sql`SELECT quantity_base::int AS stock FROM inventory WHERE product_id = 'A4'`)[0]!.stock).toBe(30);
  });
});
