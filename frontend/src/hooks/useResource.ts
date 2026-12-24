import { useCallback, useEffect, useRef, useState } from 'react';
import { App } from 'antd';
import { errorMessage } from '../lib/format';
import { onChanged } from '../lib/realtime';
import type { Topic } from '../lib/realtime';

interface LiveOptions {
  /** Refresh in the background when the server announces a change to any of these. */
  topics?: readonly Topic[];
  /** Hold background refreshes back, e.g. while a form is being compared with the loaded data; one runs on release. */
  paused?: boolean;
}

export function useResource<T>(loader: (signal: AbortSignal) => Promise<T>, { topics, paused = false }: LiveOptions = {}) {
  const [data, setData] = useState<T>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>();
  const [version, setVersion] = useState(0);
  const sequence = useRef(0);
  const loadingNow = useRef(true);
  const [stale, setStale] = useState(false);
  const background = useRef(0);
  const held = useRef(paused);
  held.current = paused;
  useEffect(() => {
    const current = ++sequence.current;
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]);
    loadingNow.current = true;
    setLoading(true); setError(undefined); setData(undefined);
    loader(signal).then(result => {
      if (!controller.signal.aborted && current === sequence.current) setData(result);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted && current === sequence.current) setError(failure);
    }).finally(() => {
      if (!controller.signal.aborted && current === sequence.current) { loadingNow.current = false; setLoading(false); }
    });
    return () => { sequence.current++; controller.abort(); };
  }, [loader, version]);
  const watched = topics?.join();
  useEffect(() => watched ? onChanged(watched.split(',') as Topic[], () => setStale(true)) : undefined, [watched]);
  // Background refresh: keeps showing the current data, and keeps it if the refresh fails.
  useEffect(() => {
    if (!stale || paused || loading || loadingNow.current) return;
    setStale(false);
    const current = sequence.current, turn = ++background.current;
    loader(AbortSignal.timeout(20000)).then(result => {
      if (current !== sequence.current || turn !== background.current) return;
      if (held.current) { setStale(true); return; }
      setData(result); setError(undefined);
    }).catch(() => undefined);
  }, [stale, paused, loading, loader]);
  const reload = useCallback(() => setVersion(value => value + 1), []);
  return { data, loading, error, reload };
}
export function useDebounced<T>(value: T, delay = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const timer = setTimeout(() => setSettled(value), delay); return () => clearTimeout(timer); }, [value, delay]);
  return settled;
}
export function useMutation() {
  const { message } = App.useApp();
  const [busy, setBusy] = useState(false);
  const gate = useRef(false);
  async function run(operation: () => Promise<unknown>, success: string, after?: () => void | Promise<void>) {
    if (gate.current) return false;
    gate.current = true; setBusy(true);
    try {
      await operation(); message.success(success); await after?.(); return true;
    } catch (error) { message.error(errorMessage(error)); return false; }
    finally { gate.current = false; setBusy(false); }
  }
  return { busy, run };
}
