import { apiBaseUrl } from './backend-api';
import { supabase } from './supabase';

/** Kinds of data the backend announces; must match Topic in backend/src/realtime/realtime-bus.service.ts. */
export type Topic = 'products' | 'units' | 'stock' | 'scanPoints' | 'users' | 'audit' | 'ai';

const COALESCE_MS = 250;
const RETRY_MS = 30_000;
type Listener = { topics: readonly Topic[]; notify: () => void };
const listeners = new Set<Listener>();
let waiting = new Set<Topic>();
let everything = false;
let timer: ReturnType<typeof setTimeout> | undefined;

/** Calls notify after any of the topics changed on the server. One write often touches several topics, so bursts are merged. */
export function onChanged(topics: readonly Topic[], notify: () => void): () => void {
  const listener = { topics, notify };
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Without topics: anything may have changed (events were missed while disconnected). */
export function announce(topics?: readonly Topic[]) {
  if (topics) topics.forEach(topic => waiting.add(topic)); else everything = true;
  timer ??= setTimeout(() => {
    const changed = waiting, all = everything;
    timer = undefined; waiting = new Set(); everything = false;
    for (const { topics: wanted, notify } of [...listeners]) if (all || wanted.some(topic => changed.has(topic))) notify();
  }, COALESCE_MS);
}

/**
 * Keeps one socket open while signed in. Purely an enhancement: every failure is silent and retried,
 * and pages keep working through REST and their refresh buttons.
 */
export function startRealtime(onSession: () => void): () => void {
  let stopped = false;
  let close = () => {};
  void (async () => {
    const { io } = await import('socket.io-client');
    if (stopped) return;
    const api = new URL(apiBaseUrl(), window.location.href);
    const socket = io(api.origin, {
      path: `${api.pathname.replace(/\/$/, '')}/realtime`,
      transports: ['websocket', 'polling'], tryAllTransports: true,
      reconnectionDelay: 2000, reconnectionDelayMax: RETRY_MS,
      // Evaluated on every attempt, so a reconnect always carries the current access token.
      auth: send => { void supabase.auth.getSession().then(({ data }) => send({ token: data.session?.access_token ?? '' }), () => send({ token: '' })); },
    });
    let retry: ReturnType<typeof setTimeout> | undefined;
    const retryIn = (delay: number) => { clearTimeout(retry); retry = setTimeout(() => socket.connect(), delay); };
    let seen = false;
    socket.on('connect', () => { if (seen) announce(); seen = true; });
    socket.on('changed', (topics: Topic[]) => announce(topics));
    socket.on('session', onSession);
    // Socket.IO only reconnects by itself after transport failures, not after the server refuses or closes a session.
    socket.on('disconnect', reason => { if (reason === 'io server disconnect') retryIn(1000); });
    socket.on('connect_error', () => { if (!socket.active) retryIn(RETRY_MS); });
    close = () => { clearTimeout(retry); socket.off(); socket.disconnect(); };
  })().catch(() => { /* The chunk could not be loaded; the app works without live updates. */ });
  return () => { stopped = true; close(); };
}
