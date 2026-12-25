// Sessions + joining (design.md §3, §10) [S-1..S-5, L-6, L-8, L-9, A-2]
import {
  HttpError,
  cleanName,
  isValidCode,
  newCode,
  newId,
  newToken,
  normalizeCode,
  nowIso,
  sha256Hex,
} from "./util";

export type SessionRow = {
  code: string;
  status: "lobby" | "live" | "finished";
  round: number;
  q_index: number;
  phase: string;
  paused: number;
  ends_at: string | null;
  timer_ends_at: string | null;
  poll_ms: number;
  version: number;
  created_at: string;
  board_json?: string | null; // leaderboard cache for board_version (0007)
  board_version?: number | null;
};

export const MAX_NAME = 24;

export async function getSession(env: Env, rawCode: string): Promise<SessionRow | null> {
  const code = normalizeCode(rawCode);
  if (!isValidCode(code)) return null;
  return env.DB.prepare("SELECT * FROM sessions WHERE code = ?").bind(code).first<SessionRow>();
}

export async function mustSession(env: Env, rawCode: string): Promise<SessionRow> {
  const s = await getSession(env, rawCode);
  if (!s) throw new HttpError(404, "unknown_code");
  return s;
}

/** POST /master/sessions: a fresh, unique code [S-1, S-2]. */
export async function createSession(env: Env) {
  for (let attempt = 0; attempt < 8; attempt++) {
    const code = newCode();
    const res = await env.DB.prepare("INSERT OR IGNORE INTO sessions (code, created_at) VALUES (?, ?)")
      .bind(code, nowIso())
      .run();
    if (res.meta.changes === 1) return { code };
  }
  throw new HttpError(500, "code_generation_failed");
}

/** GET /master/sessions */
export async function listSessions(env: Env) {
  const { results } = await env.DB.prepare(
    `SELECT s.code, s.status, s.phase, s.round, s.created_at,
            (SELECT COUNT(*) FROM players p WHERE p.session = s.code) AS players
       FROM sessions s ORDER BY s.created_at DESC LIMIT 50`,
  ).all();
  return { sessions: results };
}

/** DELETE /master/sessions/:code: removes the session and everything in it [NF-8]. */
export async function deleteSession(env: Env, rawCode: string) {
  const s = await mustSession(env, rawCode);
  const tables = ["votes", "answers", "clip_assignments", "groups", "session_skips", "adjustments", "players"];
  await env.DB.batch([
    ...tables.map((t) => env.DB.prepare(`DELETE FROM ${t} WHERE session = ?`).bind(s.code)),
    env.DB.prepare("DELETE FROM sessions WHERE code = ?").bind(s.code),
  ]);
  return { deleted: s.code };
}

/** GET /s/:code: public join check [L-6]. */
export async function sessionInfo(env: Env, rawCode: string) {
  const s = await getSession(env, rawCode);
  if (!s) return { exists: false };
  return { exists: true, code: s.code, status: s.status, joinable: s.status !== "finished" };
}

/** POST /s/:code/join {name} → {playerId, token} [L-8, L-9, A-2]. */
export async function joinSession(env: Env, rawCode: string, body: { name?: unknown }, isBot = false) {
  const s = await mustSession(env, rawCode);
  if (s.status === "finished") throw new HttpError(410, "session_finished");
  const name = cleanName(body.name);
  if (!name) throw new HttpError(400, "name_required");
  if ([...name].length > MAX_NAME) throw new HttpError(400, "name_too_long");

  const id = newId();
  const token = newToken();
  const res = await env.DB.prepare(
    `INSERT OR IGNORE INTO players (id, session, name, name_key, token_hash, is_bot, last_seen, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(id, s.code, name, name.toLocaleLowerCase("nb"), await sha256Hex(token), isBot ? 1 : 0, nowIso(), nowIso())
    .run();
  if (res.meta.changes !== 1) throw new HttpError(409, "name_taken");
  await bumpVersion(env, s.code);
  return { code: s.code, playerId: id, name, token };
}

export async function bumpVersion(env: Env, code: string) {
  await env.DB.prepare("UPDATE sessions SET version = version + 1 WHERE code = ?").bind(code).run();
}
