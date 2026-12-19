// TEST/local-only tools: bots and reset (design.md §11) [T-4, T-7]
import { effectivePhase, roundQuestions } from "./flow";
import { joinSession, mustSession, bumpVersion, type SessionRow } from "./sessions";
import { HttpError, nowIso } from "./util";

export function requireTestEnv(env: Env) {
  if (env.ENV_NAME !== "test" && (env.ENV_NAME as string) !== "local") throw new HttpError(403, "test_only");
}

const BOT_NAMES = ["Nissen", "Rudolf", "Blitzen", "Komet", "Danser", "Prancer", "Kupid", "Vixen", "Donner", "Grinchen", "Pepperkaka", "Ribbe"];

/** POST /master/s/:code/bots {n}: adds n bot players. */
export async function addBots(env: Env, code: string, body: { n?: unknown }) {
  requireTestEnv(env);
  const n = Math.min(12, Math.max(1, Number(body.n ?? 6)));
  const added: string[] = [];
  for (const base of BOT_NAMES) {
    if (added.length >= n) break;
    try {
      const r = await joinSession(env, code, { name: `Bot-${base}` }, true);
      added.push(r.name);
    } catch (e) {
      if (!(e instanceof HttpError && e.status === 409)) throw e; // name taken → try the next one
    }
  }
  return { added };
}

/** POST /master/s/:code/bots/answer: random answers for groups made only of bots. */
export async function botsAnswer(env: Env, code: string) {
  requireTestEnv(env);
  const s = (await mustSession(env, code)) as SessionRow & { board: number };
  if (effectivePhase(s) !== "open") throw new HttpError(409, "answers_closed");
  const q = (await roundQuestions(env, s.code, s.round))[s.q_index];
  if (!q || q.type === "challenge") return { answered: 0 };
  const { results } = await env.DB.prepare(
    `SELECT g.group_no, MIN(p.is_bot) AS all_bots, MIN(p.id) AS any_player FROM groups g JOIN players p ON p.id = g.player_id
      WHERE g.session = ? AND g.round = ? GROUP BY g.group_no`,
  )
    .bind(s.code, s.round)
    .all<{ group_no: number; all_bots: number; any_player: string }>();
  const rand = (n: number) => Math.floor(Math.random() * n);
  const value = () => {
    switch (q.type) {
      case "choice":
        return { choice: rand(q.options?.length ?? 2) };
      case "number":
        return { number: rand(200) };
      case "text":
        return { text: ["Julenissen", "Vet ikke 🤷", String(q.answer?.correct ?? "Ribbe")][rand(3)] };
      case "song":
        return { artist: ["Wham", "Mariah Carey", "Ukjent"][rand(3)], title: ["Last Christmas", "All I Want for Christmas", "Jingle Bells"][rand(3)] };
      case "songtext":
        return { text: ["Las Vegas", "Paris", "Bergen"][rand(3)] };
      default:
        return {};
    }
  };
  const stmts = [];
  for (const g of results.filter((r) => r.all_bots === 1)) {
    for (const slot of q.type === "song" && !q.plays ? ["A", "B"] : ["*"]) {
      stmts.push(
        env.DB.prepare(
          `INSERT INTO answers (session, question_id, round, group_no, slot, value_json, by_player, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(session, question_id, group_no, slot) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`,
        ).bind(s.code, q.id, s.round, g.group_no, slot, JSON.stringify(value()), g.any_player, nowIso()),
      );
    }
  }
  if (stmts.length) await env.DB.batch(stmts);
  await bumpVersion(env, s.code);
  return { answered: stmts.length };
}

/** POST /master/s/:code/reset: back to the lobby, keeping the players [T-4]. */
export async function resetSession(env: Env, code: string) {
  requireTestEnv(env);
  const s = await mustSession(env, code);
  await env.DB.batch([
    ...["answers", "clip_assignments", "groups", "session_skips", "adjustments", "votes"].map((t) =>
      env.DB.prepare(`DELETE FROM ${t} WHERE session = ?`).bind(s.code),
    ),
    env.DB.prepare(
      `UPDATE sessions SET status = 'lobby', phase = 'lobby', round = 0, q_index = 0, paused = 0, board = 0,
         ends_at = NULL, timer_ends_at = NULL, version = version + 1 WHERE code = ?`,
    ).bind(s.code),
  ]);
  return { reset: s.code };
}
