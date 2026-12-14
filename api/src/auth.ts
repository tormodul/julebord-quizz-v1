// Quizmaster PIN + player tokens (design.md §9) [A-1..A-3]
import { HttpError, bearer, nowIso, sameSecret, sha256Hex } from "./util";

const MAX_FAILS_PER_MINUTE = 30; // generous: the whole party shares one Wi-Fi IP

const minuteKey = () => new Date().toISOString().slice(0, 16);
const clientIp = (req: Request) => req.headers.get("CF-Connecting-IP") ?? "local";

async function failures(env: Env, ip: string): Promise<number> {
  const row = await env.DB.prepare("SELECT count FROM pin_failures WHERE ip = ? AND minute = ?")
    .bind(ip, minuteKey())
    .first<{ count: number }>();
  return row?.count ?? 0;
}

async function recordFailure(env: Env, ip: string) {
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO pin_failures (ip, minute, count) VALUES (?, ?, 1) ON CONFLICT(ip, minute) DO UPDATE SET count = count + 1",
    ).bind(ip, minuteKey()),
    env.DB.prepare("DELETE FROM pin_failures WHERE minute < ?").bind(
      new Date(Date.now() - 10 * 60_000).toISOString().slice(0, 16),
    ),
  ]);
}

/** Throws 401/429 unless the request carries the MASTER_PIN. */
export async function requireMaster(req: Request, env: Env): Promise<void> {
  const ip = clientIp(req);
  if ((await failures(env, ip)) >= MAX_FAILS_PER_MINUTE) throw new HttpError(429, "too_many_attempts");
  if (await sameSecret(bearer(req), env.MASTER_PIN)) return;
  await recordFailure(env, ip);
  throw new HttpError(401, "wrong_pin");
}

export type PlayerRow = {
  id: string;
  session: string;
  name: string;
  is_bot: number;
  last_seen: string | null;
};

const LAST_SEEN_EVERY_MS = 30_000; // keep D1 writes low: polls don't write every time

/** Resolves the player for this session from their bearer token, or throws 401. */
export async function requirePlayer(req: Request, env: Env, code: string): Promise<PlayerRow> {
  const token = bearer(req);
  if (!token) throw new HttpError(401, "no_token");
  const row = await env.DB.prepare(
    "SELECT id, session, name, is_bot, last_seen FROM players WHERE session = ? AND token_hash = ?",
  )
    .bind(code, await sha256Hex(token))
    .first<PlayerRow>();
  if (!row) throw new HttpError(401, "unknown_player");
  if (!row.last_seen || Date.now() - Date.parse(row.last_seen) > LAST_SEEN_EVERY_MS) {
    const ts = nowIso();
    await env.DB.prepare("UPDATE players SET last_seen = ? WHERE id = ?").bind(ts, row.id).run();
    row.last_seen = ts;
  }
  return row;
}
