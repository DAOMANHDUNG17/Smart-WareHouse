import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { PATH_METADATA } from '@nestjs/common/constants';
import type { Request } from 'express';
import { tap } from 'rxjs';
import { RealtimeBus } from './realtime-bus.service';
import type { Topic } from './realtime-bus.service';

/** What each controller's write endpoints change, keyed by controller path. */
const changedBy: Record<string, readonly Topic[] | undefined> = {
  products: ['products', 'units'],
  'product-units': ['units', 'products'],
  'stock-movements': ['stock'],
  'scan-points': ['scanPoints', 'audit'],
  users: ['users', 'audit'],
  account: ['audit'],
  ai: ['ai'],
};

/** Announces every successful write. Runs after the handler resolved, i.e. after its transaction committed. */
@Injectable()
export class RealtimeInterceptor implements NestInterceptor {
  constructor(private readonly bus: RealtimeBus) {}

  intercept(context: ExecutionContext, next: CallHandler) {
    if (context.getType() !== 'http') return next.handle();
    const request = context.switchToHttp().getRequest<Request>();
    const path = Reflect.getMetadata(PATH_METADATA, context.getClass()) as string;
    const topics = request.method === 'GET' ? undefined : changedBy[path];
    if (!topics) return next.handle();
    const id = request.params.id;
    const affectedUserId = path === 'users' && typeof id === 'string' ? id : undefined;
    return next.handle().pipe(tap(() => this.bus.publish({ topics, affectedUserId })));
  }
}
