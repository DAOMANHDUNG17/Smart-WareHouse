import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../src/lib/backend-api', () => ({ apiBaseUrl: () => 'https://api.example.test/api' }));
vi.mock('../../src/lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'fresh-token' } } }) } } }));
const handlers = new Map<string, (value?: unknown) => void>();
const socket = { active: false, on: vi.fn((event: string, run: (value?: unknown) => void) => handlers.set(event, run)), off: vi.fn(), connect: vi.fn(), disconnect: vi.fn() };
const io = vi.fn((_url: string, _options: { path: string; auth: (send: (value: unknown) => void) => void }) => socket);
vi.mock('socket.io-client', () => ({ io }));
import { onChanged, startRealtime } from '../../src/lib/realtime';

describe('realtime client', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal('window', { location: { href: 'https://web.example.test/' } }); handlers.clear(); vi.clearAllMocks(); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
  async function start(onSession = vi.fn()) {
    const stop = startRealtime(onSession);
    await vi.waitFor(() => expect(io).toHaveBeenCalled());
    return { stop, onSession };
  }

  it('connects beside the REST API and sends the current token on every attempt', async () => {
    const { stop } = await start();
    const [url, options] = io.mock.calls[0]!;
    expect([url, options.path]).toEqual(['https://api.example.test', '/api/realtime']);
    const sent = await new Promise(resolve => options.auth(resolve));
    expect(sent).toEqual({ token: 'fresh-token' });
    stop();
    expect(socket.disconnect).toHaveBeenCalledTimes(1);
  });

  it('merges bursts and notifies only listeners of the changed topics', async () => {
    const { stop } = await start();
    const stock = vi.fn(), users = vi.fn();
    const off = [onChanged(['stock', 'products'], stock), onChanged(['users'], users)];
    handlers.get('changed')!(['stock']); handlers.get('changed')!(['products', 'units']);
    vi.advanceTimersByTime(300);
    expect(stock).toHaveBeenCalledTimes(1); expect(users).not.toHaveBeenCalled();
    off.forEach(run => run()); stop();
  });

  it('refreshes everything after a reconnect because events were missed, but not on the first connect', async () => {
    const { stop } = await start();
    const users = vi.fn(); const off = onChanged(['users'], users);
    handlers.get('connect')!(); vi.advanceTimersByTime(300);
    expect(users).not.toHaveBeenCalled();
    handlers.get('connect')!(); vi.advanceTimersByTime(300);
    expect(users).toHaveBeenCalledTimes(1);
    off(); stop();
  });

  it('comes back after the server ends the session, and reports account changes', async () => {
    const { stop, onSession } = await start();
    handlers.get('session')!(); expect(onSession).toHaveBeenCalledTimes(1);
    handlers.get('disconnect')!('io server disconnect'); vi.advanceTimersByTime(1000);
    expect(socket.connect).toHaveBeenCalledTimes(1);
    handlers.get('connect_error')!(); vi.advanceTimersByTime(29_000);
    expect(socket.connect).toHaveBeenCalledTimes(1);
    stop(); vi.advanceTimersByTime(60_000);
    expect(socket.connect).toHaveBeenCalledTimes(1);
  });
});
