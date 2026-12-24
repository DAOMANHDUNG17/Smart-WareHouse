import { Logger, OnModuleDestroy } from '@nestjs/common';
import { OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit, WebSocketGateway } from '@nestjs/websockets';
import { decodeJwt } from 'jose';
import type { Subscription } from 'rxjs';
import type { Server, Socket } from 'socket.io';
import { AuthGuard } from '../auth/auth.guard';
import type { BusinessUser } from '../auth/auth.types';
import { adminTopics, RealtimeBus } from './realtime-bus.service';
import type { RealtimeEvent } from './realtime-bus.service';

const ADMIN_ROOM = 'role:ADMIN';
const userRoom = (id: string | number) => `user:${id}`;

interface SocketData { user: BusinessUser; expiry?: NodeJS.Timeout }

/**
 * One-way channel: tells signed-in browsers which data changed ('changed') or that their own account did ('session').
 * Carries no business data and accepts no messages, so the REST guards stay the only access control on data.
 */
@WebSocketGateway({ path: '/api/realtime', serveClient: false, maxHttpBufferSize: 10_000 })
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy {
  private readonly logger = new Logger(RealtimeGateway.name);
  private subscription?: Subscription;

  constructor(private readonly auth: AuthGuard, private readonly bus: RealtimeBus) {}

  afterInit(server: Server) {
    server.use((socket, next) => {
      this.admit(socket).then(() => next(), () => next(new Error('UNAUTHORIZED')));
    });
    this.subscription = this.bus.events.subscribe(event => {
      // The write already succeeded; a broadcast problem must never turn it into an error.
      try { this.broadcast(server, event); }
      catch (error) { this.logger.error(`Broadcast failed: ${(error as Error)?.message ?? 'unknown error'}`); }
    });
  }

  private async admit(socket: Socket) {
    const token: unknown = socket.handshake.auth?.token;
    if (typeof token !== 'string' || !token) throw new Error('Missing token');
    const data = socket.data as SocketData;
    data.user = await this.auth.authenticate(token);
  }

  async handleConnection(socket: Socket) {
    const data = socket.data as SocketData;
    await socket.join([userRoom(data.user.user_id), `role:${data.user.role}`]);
    const expiresAt = this.expiryOf(socket.handshake.auth.token as string);
    // The browser reconnects by itself with its refreshed token.
    if (expiresAt) data.expiry = setTimeout(() => socket.disconnect(true), Math.min(Math.max(expiresAt - Date.now(), 0), 2 ** 31 - 1));
  }

  handleDisconnect(socket: Socket) {
    clearTimeout((socket.data as SocketData).expiry);
  }

  onModuleDestroy() {
    this.subscription?.unsubscribe();
  }

  private broadcast(server: Server, { topics, affectedUserId }: RealtimeEvent) {
    const open = topics.filter(topic => !adminTopics.includes(topic));
    server.to(ADMIN_ROOM).emit('changed', topics);
    if (open.length) server.except(ADMIN_ROOM).emit('changed', open);
    if (affectedUserId) {
      // Reconnecting re-reads role and status, so a locked or demoted account cannot keep its old rooms.
      server.to(userRoom(affectedUserId)).emit('session');
      server.in(userRoom(affectedUserId)).disconnectSockets();
    }
  }

  private expiryOf(token: string): number | undefined {
    try {
      const { exp } = decodeJwt(token);
      return exp === undefined ? undefined : exp * 1000;
    } catch { return undefined; }
  }
}
