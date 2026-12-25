// Polling with a server-set interval, paused while the tab is hidden (design.md §8) [F-1, NF-2, F-9]
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "./api";

type PollSession = { pollMs?: number; serverNow?: string; version?: number; phase?: string; status?: string };

const FULL_EVERY_MS = 30_000; // a full view at least this often, even if "unchanged" (safety net)
const IDLE_AFTER_MS = 10 * 60_000; // nothing changed for 10 min → slow polling
const IDLE_POLL_MS = 15_000;
const IDLE_FULL_EVERY_MS = 5 * 60_000; // a forgotten tab: a full view only every 5 min (≈ 300 small polls/hour)
const FINISHED_POLL_MS = 30_000;

/** `since` is "" (full view) or "v=<version>&ph=<phase>": the server then replies {unchanged: true} if nothing changed. */
export function usePoll<T extends { session?: PollSession }>(
  fetcher: (signal: AbortSignal, since: string) => Promise<T>,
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
  const have = useRef<{ version: number; phase: string; status?: string } | null>(null);
  const lastFull = useRef(0);
  const lastChange = useRef(Date.now());

  const tick = useCallback(async () => {
    clearTimeout(timer.current);
    const ctrl = new AbortController();
    const kill = setTimeout(() => ctrl.abort(), 8000);
    let next = 2000;
    try {
      const idle = Date.now() - lastChange.current > IDLE_AFTER_MS || have.current?.status === "finished";
      const full = !have.current || Date.now() - lastFull.current > (idle ? IDLE_FULL_EVERY_MS : FULL_EVERY_MS);
      const since = full ? "" : `v=${have.current!.version}&ph=${encodeURIComponent(have.current!.phase)}`;
      const d = await fetchRef.current(ctrl.signal, since);
      if (d.session?.serverNow) skew.current = Date.parse(d.session.serverNow) - Date.now();
      next = d.session?.pollMs ?? 2000;
      if (!(d as { unchanged?: boolean }).unchanged) {
        lastFull.current = Date.now();
        const s = d.session;
        if (!have.current || s?.version !== have.current.version || s?.phase !== have.current.phase) lastChange.current = Date.now();
        have.current = s?.version !== undefined && s.phase ? { version: s.version, phase: s.phase, status: s.status } : null;
        setData(d);
      }
      // forgotten tabs: slow down when nothing happens, and once the quiz is over
      if (Date.now() - lastChange.current > IDLE_AFTER_MS) next = Math.max(next, IDLE_POLL_MS);
      if (have.current?.status === "finished") next = Math.max(next, FINISHED_POLL_MS);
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
