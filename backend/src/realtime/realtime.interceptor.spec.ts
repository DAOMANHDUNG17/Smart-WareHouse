import type { ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of, throwError } from 'rxjs';
import { AccountController, AdminPasswordController } from '../account/account.controller';
import { ProductsController } from '../products/products.controller';
import { StockMovementsController } from '../stock-movements/stock-movements.controller';
import { UsersController } from '../users/users.controller';
import { RealtimeBus } from './realtime-bus.service';
import type { RealtimeEvent } from './realtime-bus.service';
import { RealtimeInterceptor } from './realtime.interceptor';

describe('RealtimeInterceptor', () => {
  const bus = new RealtimeBus();
  const interceptor = new RealtimeInterceptor(bus);
  let events: RealtimeEvent[];
  beforeEach(() => { events = []; });
  bus.events.subscribe(event => events.push(event));
  const context = (controller: unknown, method: string, params: object = {}) => ({
    getType: () => 'http', getClass: () => controller, switchToHttp: () => ({ getRequest: () => ({ method, params }) }),
  }) as unknown as ExecutionContext;

  it.each([
    [StockMovementsController, 'POST', {}, { topics: ['stock'] }],
    [ProductsController, 'PATCH', { id: 'SP-01' }, { topics: ['products', 'units'] }],
    [UsersController, 'PATCH', { id: '7' }, { topics: ['users', 'audit'], affectedUserId: '7' }],
    [UsersController, 'POST', {}, { topics: ['users', 'audit'] }],
    [AdminPasswordController, 'PATCH', { id: '7' }, { topics: ['users', 'audit'], affectedUserId: '7' }],
    [AccountController, 'PATCH', {}, { topics: ['audit'] }],
  ])('%p %s publishes what changed', async (controller, method, params, expected) => {
    await lastValueFrom(interceptor.intercept(context(controller, method, params), { handle: () => of('ok') }));
    expect(events).toEqual([expected]);
  });

  it('publishes nothing for reads and failed writes', async () => {
    await lastValueFrom(interceptor.intercept(context(ProductsController, 'GET'), { handle: () => of('ok') }));
    await expect(lastValueFrom(interceptor.intercept(context(ProductsController, 'POST'), { handle: () => throwError(() => new Error('409')) }))).rejects.toThrow('409');
    expect(events).toEqual([]);
  });
});
