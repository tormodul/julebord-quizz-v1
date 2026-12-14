// Environment switch + storage + fetch helpers (design.md §11) [T-2, T-3, T-8]
//   ?api=test | live | local   → remembered in localStorage["jq.api"]
//   every other key is namespaced per environment: jq.<env>.<key>

export type ApiEnv = "live" | "test" | "local";

const API_URLS: Record<ApiEnv, string> = {
  live: import.meta.env.VITE_API_URL || "https://julebord-quiz-api.roforgull.workers.dev",
  test: "https://julebord-quiz-api-test.roforgull.workers.dev",
  local: "http://localhost:8787",
};

function resolveEnv(): ApiEnv {
  const fromUrl = new URLSearchParams(location.search).get("api");
  if (fromUrl === "live" || fromUrl === "test" || fromUrl === "local") {
    localStorage.setItem("jq.api", fromUrl);
    return fromUrl;
  }
  const stored = localStorage.getItem("jq.api");
  if (stored === "live" || stored === "test" || stored === "local") return stored;
  return import.meta.env.DEV ? "local" : "live";
}

export const API_ENV: ApiEnv = resolveEnv();
export const API_URL = API_URLS[API_ENV];
export const IS_LIVE = API_ENV === "live";

/** localStorage, namespaced per environment so TEST and LIVE identities never mix [T-3]. */
export const store = {
  get<T>(key: string): T | null {
    try {
      const raw = localStorage.getItem(`jq.${API_ENV}.${key}`);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  },
  set(key: string, value: unknown) {
    localStorage.setItem(`jq.${API_ENV}.${key}`, JSON.stringify(value));
  },
  remove(key: string) {
    localStorage.removeItem(`jq.${API_ENV}.${key}`);
  },
};

/** The current time; outside LIVE, ?now=2026-12-19T17:59:50 shifts the clock [T-8]. */
const nowOverride = (() => {
  if (IS_LIVE) return 0;
  const raw = new URLSearchParams(location.search).get("now");
  const t = raw ? Date.parse(raw) : NaN;
  return Number.isFinite(t) ? t - Date.now() : 0;
})();
export const now = () => Date.now() + nowOverride;

export class ApiError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}

export async function api<T = unknown>(
  method: string,
  path: string,
  opts: { body?: unknown; token?: string; signal?: AbortSignal } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  const res = await fetch(API_URL + path, {
    method,
    headers,
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    signal: opts.signal,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error ?? "network", data?.message);
  return data as T;
}
