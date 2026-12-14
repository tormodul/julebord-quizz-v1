// Polling with a server-set interval, paused while the tab is hidden (design.md §8) [F-1, NF-2, F-9]
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "./api";

export function usePoll<T extends { session?: { pollMs?: number; serverNow?: string } }>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  opts: { onAuthError?: () => void; enabled?: boolean } = {},
) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [offline, setOffline] = useState(false);
  const skew = useRef(0); // serverNow − local clock, so countdowns match the server
  const timer = useRef<number | undefined>(undefined);
  const fetchRef = useRef(fetcher);
  fetchRef.current = fetcher;
  const authRef = useRef(opts.onAuthError);
  authRef.current = opts.onAuthError;
  const enabled = opts.enabled ?? true;

  const tick = useCallback(async () => {
    clearTimeout(timer.current);
    const ctrl = new AbortController();
    const kill = setTimeout(() => ctrl.abort(), 8000);
    let next = 2000;
    try {
      const d = await fetchRef.current(ctrl.signal);
      if (d.session?.serverNow) skew.current = Date.parse(d.session.serverNow) - Date.now();
      next = d.session?.pollMs ?? 2000;
      setData(d);
      setError(null);
      setOffline(false);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) authRef.current?.();
      else if (e instanceof ApiError && e.status !== 0 && e.code !== "network") setError(e);
      else setOffline(true);
      next = 3000;
    } finally {
      clearTimeout(kill);
    }
    if (!document.hidden) timer.current = window.setTimeout(tick, next);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    tick();
    const onVis = () => (document.hidden ? clearTimeout(timer.current) : tick());
    document.addEventListener("visibilitychange", onVis);
    addEventListener("online", tick);
    return () => {
      clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", onVis);
      removeEventListener("online", tick);
    };
  }, [tick, enabled]);

  const serverNow = useCallback(() => Date.now() + skew.current, []);
  return { data, error, offline, refresh: tick, serverNow };
}

/** Re-render every `ms` (for countdowns). */
export function useTicker(ms = 500) {
  const [, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set((x) => x + 1), ms);
    return () => clearInterval(id);
  }, [ms]);
}
