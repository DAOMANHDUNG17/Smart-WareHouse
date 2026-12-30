import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';

/** Kinds of data a browser may be showing. Events only name them; the data itself is re-read through the REST API. */
export type Topic = 'products' | 'units' | 'stock' | 'scanPoints' | 'users' | 'audit' | 'ai';
/** Topics whose REST endpoints are ADMIN-only; other roles are not told that these changed. */
export const adminTopics: readonly Topic[] = ['users', 'audit', 'ai'];

export interface RealtimeEvent {
  topics: readonly Topic[];
  /** Business user whose role, status or scan points may have changed. */
  affectedUserId?: string;
}

/** Decouples the code that changes data from the socket server. */
@Injectable()
export class RealtimeBus {
  readonly events = new Subject<RealtimeEvent>();

  publish(event: RealtimeEvent): void {
    this.events.next(event);
  }
}
