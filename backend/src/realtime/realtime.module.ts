import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuthModule } from '../auth/auth.module';
import { DatabaseModule } from '../database/database.module';
import { RealtimeBus } from './realtime-bus.service';
import { RealtimeGateway } from './realtime.gateway';
import { RealtimeInterceptor } from './realtime.interceptor';

/** Global so any service can publish a change. */
@Global()
@Module({
  imports: [AuthModule, DatabaseModule],
  providers: [RealtimeBus, RealtimeGateway, { provide: APP_INTERCEPTOR, useClass: RealtimeInterceptor }],
  exports: [RealtimeBus],
})
export class RealtimeModule {}
