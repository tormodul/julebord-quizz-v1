// The live flow: state machine, views per role, answers, scoring (design.md §4, §6, §7, §9)
import { isMatch } from "../../shared/match";
import { CATEGORIES, isSongType, type Category, type Question, type Slot } from "../../shared/types";
import type { PlayerRow } from "./auth";
import { shuffleGroups } from "./groups";
import { sessionAssignments } from "./clips";
import { fromRow } from "./questions";
import { bumpVersion, mustSession, type SessionRow } from "./sessions";
import { HttpError, nowIso } from "./util";

export type Phase = "lobby" | "groups" | "intro" | "open" | "locked" | "reveal" | "leaderboard" | "podium";
type Session = SessionRow & { board: number };
const LAST_ROUND = CATEGORIES.length - 1;

// ---------------------------------------------------------------- helpers

/** Active, non-skipped questions of a round, in play order. */
export async function roundQuestions(env: Env, code: string, round: number): Promise<Question[]> {
  const category = CATEGORIES[round];
  const { results } = await env.DB.prepare(
    `SELECT * FROM questions WHERE category = ? AND active = 1
       AND id NOT IN (SELECT question_id FROM session_skips WHERE session = ?)
     ORDER BY sort, id`,
  )
    .bind(category, code)
    .all();
  // "pass" songs alternate through the round: 1st A plays/B answers, 2nd B plays/A answers, …
  let k = 0;
  return results.map((r) => {
    const q = fromRow(r as never);
    if (q.answerSlot !== "pass") return q;
    const plays = k++ % 2 === 0 ? "A" : "B";
    return { ...q, plays, answerSlot: plays === "A" ? "B" : "A" } as Question;
  });
}

/** Which clip_assignments slot this phone plays for a song question, or null (doesn't play).
 *  "pass" questions have one song per group (slot "P"); "each" questions one per phone (A/B). */
export function clipSlotFor(q: Question, slot: Slot): string | null {
  if (!isSongType(q.type) || slot === "C") return null;
  if (q.plays) return slot === q.plays || slot === "AB" ? "P" : null;
  return songSlot(slot);
}
/** The group's song for the reveal (whoever played it). */
const revealSlot = (q: Question, slot: Slot) => (q.plays ? "P" : songSlot(slot));

/** Phase with the time limit applied lazily: an expired open question counts as locked [Q-10]. */
export function effectivePhase(s: Session): Phase {
  if (s.phase === "open" && s.ends_at && Date.now() > Date.parse(s.ends_at)) return "locked";
  return s.phase as Phase;
}

const isQuestionPhase = (p: Phase) => p === "open" || p === "locked" || p === "reveal";

type GroupRow = { player_id: string; group_no: number; slot: Slot; name: string; is_bot: number };
async function roundGroups(env: Env, code: string, round: number): Promise<GroupRow[]> {
  const { results } = await env.DB.prepare(
    `SELECT g.player_id, g.group_no, g.slot, p.name, p.is_bot FROM groups g JOIN players p ON p.id = g.player_id
      WHERE g.session = ? AND g.round = ? ORDER BY g.group_no, g.slot`,
  )
    .bind(code, round)
    .all<GroupRow>();
  return results;
}

export type BoardRow = { id: string; name: string; isBot: boolean; points: number; rank: number };

/** Individual totals: each scored group answer is credited to every member of that group in that round [GR-6, SC-4]. */
/** The leaderboard, computed once per session version and cached on the session row (every score change bumps the version). */
export async function cachedBoard(env: Env, s: SessionRow): Promise<BoardRow[]> {
  if (s.board_json && s.board_version === s.version) return JSON.parse(s.board_json) as BoardRow[];
  const board = await leaderboard(env, s.code);
  // no version bump; "AND version = ?" so a concurrent change is never cached under a newer version
  await env.DB.prepare("UPDATE sessions SET board_json = ?, board_version = ? WHERE code = ? AND version = ?")
    .bind(JSON.stringify(board), s.version, s.code, s.version)
    .run();
  return board;
}

/** Polling shortcut: the client sends the version + phase it has (?v=&ph=); if nothing changed, a tiny reply (1 row read). */
export function unchangedReply(s: SessionRow, req: Request) {
  const u = new URL(req.url);
  const v = u.searchParams.get("v");
  const phase = effectivePhase(s as Session);
  if (v === null || v !== String(s.version) || u.searchParams.get("ph") !== phase) return null;
  return { unchanged: true, session: { version: s.version, phase, pollMs: s.poll_ms, serverNow: nowIso() } };
}

export async function leaderboard(env: Env, code: string): Promise<BoardRow[]> {
  const { results } = await env.DB.prepare(
    `WITH credits AS (
       SELECT g.player_id, a.points AS pts FROM groups g
         JOIN answers a ON a.session = g.session AND a.round = g.round AND a.group_no = g.group_no
        WHERE g.session = ?1 AND a.points IS NOT NULL
          AND (a.slot IN ('*', 'A', 'B') OR a.slot = g.player_id) -- solo/vote rows: only that player
       UNION ALL
       SELECT player_id, points FROM adjustments WHERE session = ?1 AND player_id IS NOT NULL
       UNION ALL
       SELECT g.player_id, ad.points FROM adjustments ad
         JOIN groups g ON g.session = ad.session AND g.round = ad.round AND g.group_no = ad.group_no
        WHERE ad.session = ?1 AND ad.player_id IS NULL
     )
     SELECT p.id, p.name, p.is_bot, COALESCE(SUM(c.pts), 0) AS points
       FROM players p LEFT JOIN credits c ON c.player_id = p.id
      WHERE p.session = ?1 GROUP BY p.id ORDER BY points DESC, p.name COLLATE NOCASE`,
  )
    .bind(code)
    .all<{ id: string; name: string; is_bot: number; points: number }>();
  let rank = 0;
  let last: number | null = null;
  return results.map((r, i) => {
    if (r.points !== last) rank = i + 1; // 1, 1, 3 (ties share a rank)
    last = r.points;
    return { id: r.id, name: r.name, isBot: !!r.is_bot, points: Math.round(r.points * 100) / 100, rank };
  });
}

// ---------------------------------------------------------------- the question views (the ONLY path to non-master data)

export type ViewSlot = Slot | "screen";

/** Every player answers on their own phone (also C): vote questions and solo questions. */
export const perPlayer = (q: Question) => !!q.answer?.vote || q.answerSlot === "solo";

/** What a phone in `slot` (or the presenter screen) may see of a question [SP-1..SP-3, QM-2, D-6]. */
export function publicQuestionView(q: Question, slot: ViewSlot | null, phase: Phase, index: number, count: number) {
  const split = !!(q.partA && q.partB);
  let part = null as Question["partA"];
  if (split && slot === "A") part = q.partA;
  if (split && slot === "B") part = q.partB;
  if (split && slot === "AB")
    part = { text: [q.partA?.text, q.partB?.text].filter(Boolean).join("\n\n"), showsOptions: true };

  const answers =
    q.type === "challenge"
      ? false
      : slot === "AB"
        ? true
        : q.answerSlot === "any" || q.answerSlot === "each"
          ? slot === "A" || slot === "B"
          : slot === q.answerSlot;

  let showOptions = false;
  if (q.type === "choice") {
    if (!split) showOptions = true; // shared: everyone (also the screen)
    else if (slot === "A" || slot === "B" || slot === "AB") {
      const anyPartHasOptions = q.partA?.showsOptions || q.partB?.showsOptions;
      showOptions = anyPartHasOptions ? !!part?.showsOptions : answers;
    }
  }

  const view: Record<string, unknown> = {
    id: q.id,
    type: q.type,
    category: q.category,
    number: index + 1,
    count,
    shared: q.shared,
    split,
    part: slot === "C" || slot === "screen" ? null : part,
    options: showOptions ? q.options : null,
    // vote questions: every phone (also C) writes its own answer
    canAnswer: perPlayer(q) ? slot !== null && slot !== "screen" : answers && slot !== "C" && slot !== "screen",
    answerSlot: q.answerSlot,
    plays: q.plays ?? null,
    vote: !!q.answer?.vote,
    points: q.points,
    timeLimitS: q.timeLimitS,
  };
  if (phase === "reveal") {
    view.options = q.options; // everyone sees the options at the reveal
    view.correct = q.answer?.correct ?? null;
    view.note = q.answer?.note ?? null;
    // split question: at the reveal everyone (also the screen) sees the real question = the part without the options
    if (split) {
      const qPart = [q.partA, q.partB].find((p) => p && !p.showsOptions && p.text);
      view.revealText = qPart?.text ?? null;
    }
  }
  return view;
}

// ---------------------------------------------------------------- player view: GET /s/:code/me

export async function playerView(env: Env, code: string, player: PlayerRow) {
  const s = (await mustSession(env, code)) as Session;
  const phase = effectivePhase(s);
  const [groups, board] = await Promise.all([
    s.status === "lobby" ? Promise.resolve([] as GroupRow[]) : roundGroups(env, s.code, s.round),
    cachedBoard(env, s),
  ]);
  const me = groups.find((g) => g.player_id === player.id) ?? null;
  const mine = board.find((b) => b.id === player.id);

  const out: Record<string, unknown> = {
    session: sessionSummary(s, phase, await playableRounds(env, s.code)),
    me: { id: player.id, name: player.name, points: mine?.points ?? 0, rank: mine?.rank ?? null, of: board.length },
    group: me
      ? {
          no: me.group_no,
          slot: me.slot,
          mates: groups.filter((g) => g.group_no === me.group_no && g.player_id !== player.id).map((g) => ({ name: g.name, slot: g.slot })),
        }
      : null,
  };

  if (phase === "lobby") {
    out.players = board.map((b) => b.name);
  }
  if (phase === "leaderboard" || phase === "podium" || s.board) {
    out.leaderboard = board.map(({ name, points, rank, id }) => ({ name, points, rank, me: id === player.id }));
  }

  if (isQuestionPhase(phase)) {
    const qs = await roundQuestions(env, s.code, s.round);
    const q = qs[s.q_index];
    if (q) {
      out.question = publicQuestionView(q, me?.slot ?? null, phase, s.q_index, qs.length);
      if (me) {
        const rows = await groupAnswers(env, s.code, q.id, me.group_no);
        const visible = perPlayer(q)
          ? rows.filter((r) => r.slot === player.id)
          : q.type === "song" && !q.plays
            ? rows.filter((r) => r.slot === songSlot(me.slot))
            : rows;
        out.answer = visible.map((r) => ({
          slot: r.slot,
          value: r.value_json ? JSON.parse(r.value_json) : null,
          points: phase === "reveal" ? r.points : undefined,
        }))[0] ?? null;
        if (isSongType(q.type)) {
          // the clip is fetched separately (GET /s/:code/clip); here only whether this phone plays one
          const mySlot = clipSlotFor(q, me.slot);
          const a = await env.DB.prepare(
            `SELECT a.clip_id, COALESCE(a.answer, c.answer) AS answer, c.start_s, c.play_s FROM clip_assignments a JOIN clips c ON c.id = a.clip_id
              WHERE a.session = ? AND a.question_id = ? AND a.group_no = ? AND a.slot = ?`,
          )
            .bind(s.code, q.id, me.group_no, mySlot ?? revealSlot(q, me.slot))
            .first<{ clip_id: string; answer: string | null; start_s: number | null; play_s: number | null }>();
          out.clip = {
            plays: !!mySlot,
            available: !!a && !!mySlot,
            key: a && mySlot ? `${a.clip_id}:${a.start_s ?? 0}:${a.play_s ?? q.clipS ?? 0}` : null,
            startS: a?.start_s ?? 0,
            lengthS: a?.play_s ?? q.clipS ?? null,
          };
          if (phase === "reveal" && a) out.song = { ...(await songInfo(env, a.clip_id)), answer: a.answer };
        }
        if (phase === "reveal") {
          out.groupPoints = (q.answerSlot === "solo" ? visible : rows).reduce((sum, r) => sum + (r.points ?? 0), 0);
          if (q.answer?.vote) {
            const all = await voteBoard(env, s.code, q.id);
            const mine = await env.DB.prepare("SELECT target FROM votes WHERE session = ? AND question_id = ? AND player_id = ?")
              .bind(s.code, q.id, player.id)
              .first<{ target: string | null }>();
            out.vote = { options: all.filter((o) => o.groupNo !== me.group_no).map(({ key, text }) => ({ key, text })), mine: mine?.target ?? null };
          }
        }
      }
    }
  }
  return out;
}

/** In music, a solo phone (AB) answers as A. */
const songSlot = (slot: Slot) => (slot === "B" ? "B" : "A");

type AnswerRow = { group_no: number; slot: string; value_json: string | null; points: number | null; auto: number | null; updated_at: string; by_player: string | null };
async function groupAnswers(env: Env, code: string, qid: string, groupNo: number) {
  const { results } = await env.DB.prepare(
    "SELECT group_no, slot, value_json, points, auto, updated_at, by_player FROM answers WHERE session = ? AND question_id = ? AND group_no = ?",
  )
    .bind(code, qid, groupNo)
    .all<AnswerRow>();
  return results;
}

async function songInfo(env: Env, clipId: string) {
  return env.DB.prepare("SELECT title, artist, spotify_url AS spotifyUrl, cover_url AS coverUrl FROM clips WHERE id = ?")
    .bind(clipId)
    .first();
}

/** Round numbers (category indexes) that have at least one active, not-skipped question; empty rounds are skipped. */
async function playableRounds(env: Env, code: string): Promise<number[]> {
  const { results } = await env.DB.prepare(
    `SELECT DISTINCT category FROM questions WHERE active = 1 AND id NOT IN (SELECT question_id FROM session_skips WHERE session = ?)`,
  )
    .bind(code)
    .all<{ category: string }>();
  const cats = new Set(results.map((r) => r.category));
  const rounds = CATEGORIES.map((c, i) => (cats.has(c) ? i : -1)).filter((i) => i >= 0);
  return rounds.length ? rounds : [0];
}

function sessionSummary(s: Session, phase: Phase, rounds: number[]) {
  return {
    code: s.code,
    status: s.status,
    phase,
    round: s.round,
    category: CATEGORIES[s.round] as Category,
    rounds: Math.max(rounds.length, rounds.indexOf(s.round) + 1), // shown as "Runde x av y"
    paused: !!s.paused,
    board: !!s.board,
    endsAt: s.ends_at,
    timerEndsAt: s.timer_ends_at,
    pollMs: s.poll_ms,
    version: s.version,
    serverNow: nowIso(),
  };
}

// ---------------------------------------------------------------- answers: PUT /s/:code/answer

export async function submitAnswer(env: Env, code: string, player: PlayerRow, body: { questionId?: unknown; value?: unknown }) {
  const s = (await mustSession(env, code)) as Session;
  if (effectivePhase(s) !== "open" || s.paused) throw new HttpError(409, "answers_closed");
  const qs = await roundQuestions(env, s.code, s.round);
  const q = qs[s.q_index];
  if (!q || body.questionId !== q.id) throw new HttpError(409, "not_current_question");
  const g = await env.DB.prepare("SELECT group_no, slot FROM groups WHERE session = ? AND round = ? AND player_id = ?")
    .bind(s.code, s.round, player.id)
    .first<{ group_no: number; slot: Slot }>();
  if (!g) throw new HttpError(403, "no_group");
  const view = publicQuestionView(q, g.slot, "open", s.q_index, qs.length);
  if (!view.canAnswer) throw new HttpError(403, "not_your_turn");

  const value = validateValue(q, body.value);
  // vote questions: one answer per player (slot = player id); songs "each": per phone; else per group
  const slot = perPlayer(q) ? player.id : q.type === "song" && !q.plays ? songSlot(g.slot) : "*";
  await env.DB.prepare(
    `INSERT INTO answers (session, question_id, round, group_no, slot, value_json, by_player, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(session, question_id, group_no, slot) DO UPDATE SET
       value_json = excluded.value_json, by_player = excluded.by_player, updated_at = excluded.updated_at`,
  )
    .bind(s.code, q.id, s.round, g.group_no, slot, JSON.stringify(value), player.id, nowIso())
    .run();
  await bumpVersion(env, s.code);
  return { ok: true, saved: value };
}

function validateValue(q: Question, v: unknown): Record<string, unknown> {
  const o = (v ?? {}) as Record<string, unknown>;
  if (JSON.stringify(o).length > 1024) throw new HttpError(413, "answer_too_long");
  const text = (x: unknown, max: number) => {
    if (typeof x !== "string") throw new HttpError(400, "bad_answer");
    return x.slice(0, max);
  };
  switch (q.type) {
    case "choice": {
      const c = o.choice;
      if (!Number.isInteger(c) || (c as number) < 0 || (c as number) >= (q.options?.length ?? 0)) throw new HttpError(400, "bad_answer");
      return { choice: c };
    }
    case "number": {
      const n = typeof o.number === "string" ? Number(String(o.number).replace(",", ".").replace(/\s/g, "")) : o.number;
      if (typeof n !== "number" || !Number.isFinite(n)) throw new HttpError(400, "bad_answer");
      return { number: n };
    }
    case "text":
      return { text: text(o.text, 300) };
    case "song":
      return { artist: text(o.artist ?? "", 120), title: text(o.title ?? "", 120) };
    case "songtext":
      return { text: text(o.text ?? "", 300) };
    default:
      throw new HttpError(400, "no_answers_for_this_type");
  }
}

// ---------------------------------------------------------------- auto-scoring at reveal [SC-1, SC-2, Q-9]

export async function autoScore(env: Env, code: string, q: Question) {
  const { results } = await env.DB.prepare(
    "SELECT group_no, slot, value_json, auto FROM answers WHERE session = ? AND question_id = ?",
  )
    .bind(code, q.id)
    .all<{ group_no: number; slot: string; value_json: string | null; auto: number | null }>();
  const scorable = results.filter((r) => r.auto !== 0 && r.value_json); // never overwrite manual scores
  const set = (r: { group_no: number; slot: string }, pts: number) =>
    env.DB.prepare(
      "UPDATE answers SET points = ?, auto = 1 WHERE session = ? AND question_id = ? AND group_no = ? AND slot = ? AND (auto IS NULL OR auto = 1)",
    ).bind(pts, code, q.id, r.group_no, r.slot);
  const stmts = [];

  if (q.type === "choice") {
    for (const r of scorable) stmts.push(set(r, JSON.parse(r.value_json!).choice === q.answer?.correct ? q.points : 0));
  } else if (q.type === "number" && typeof q.answer?.correct === "number") {
    const diffs = scorable.map((r) => ({ r, d: Math.abs(JSON.parse(r.value_json!).number - (q.answer!.correct as number)) }));
    const best = Math.min(...diffs.map((x) => x.d));
    for (const { r, d } of diffs) stmts.push(set(r, d === best ? q.points : 0));
  } else if (q.type === "text" && q.answerSlot === "solo" && typeof q.answer?.correct === "string" && q.answer.correct.trim()) {
    // solo text with a fasit: typo-tolerant, any alias or "/"-alternative counts; empty fasit → scored by hand
    const alts = [...q.answer.correct.split(/\s*[\/;|]\s*/), ...(q.answer.aliases ?? [])].filter(Boolean);
    for (const r of scorable) stmts.push(set(r, isMatch(JSON.parse(r.value_json!).text, alts[0], alts) ? q.points : 0));
  } else if (isSongType(q.type)) {
    const { results: assigned } = await env.DB.prepare(
      `SELECT a.group_no, a.slot, COALESCE(a.answer, c.answer) AS answer, c.title, c.artist FROM clip_assignments a JOIN clips c ON c.id = a.clip_id
        WHERE a.session = ? AND a.question_id = ?`,
    )
      .bind(code, q.id)
      .all<{ group_no: number; slot: string; answer: string | null; title: string; artist: string }>();
    for (const r of scorable) {
      const song = assigned.find((a) => a.group_no === r.group_no && a.slot === (q.plays ? "P" : r.slot));
      if (!song) continue;
      const v = JSON.parse(r.value_json!);
      if (q.type === "song") {
        const artists = song.artist.split(/,\s*|\s+&\s+/);
        const pts = (isMatch(v.artist, song.artist, artists) ? q.points / 2 : 0) + (isMatch(v.title, song.title) ? q.points / 2 : 0);
        stmts.push(set(r, pts));
      } else if (song.answer) {
        // "Las Vegas / Vegas": any of the slash-separated answers counts, with typo tolerance
        const alts = song.answer.split(/\s*[\/;|]\s*/).filter(Boolean);
        stmts.push(set(r, isMatch(v.text, alts[0], alts) ? q.points : 0));
      } // no expected answer → the master scores it by hand
    }
  }
  if (stmts.length) await env.DB.batch(stmts);
}

// ---------------------------------------------------------------- master actions [F-1..F-8]

type Patch = Partial<Pick<Session, "status" | "round" | "q_index" | "phase" | "paused" | "ends_at" | "timer_ends_at" | "poll_ms" | "board">>;

async function patch(env: Env, code: string, p: Patch) {
  const keys = Object.keys(p) as (keyof Patch)[];
  if (!keys.length) return;
  await env.DB.prepare(
    `UPDATE sessions SET ${keys.map((k) => `${k} = ?`).join(", ")}, version = version + 1 WHERE code = ?`,
  )
    .bind(...keys.map((k) => p[k] ?? null), code)
    .run();
}

const endsAt = (q: Question | undefined) => (q?.timeLimitS ? new Date(Date.now() + q.timeLimitS * 1000).toISOString() : null);

/** Open question `index` of the round, or the round's leaderboard if there are no more. */
async function openOrBoard(env: Env, s: Session, index: number): Promise<Patch> {
  const qs = await roundQuestions(env, s.code, s.round);
  if (index < qs.length) return { phase: "open", q_index: index, ends_at: endsAt(qs[index]), timer_ends_at: null };
  return { phase: "leaderboard", ends_at: null, timer_ends_at: null };
}

export async function masterAction(env: Env, code: string, body: Record<string, unknown>) {
  const s = (await mustSession(env, code)) as Session;
  const phase = effectivePhase(s);
  const action = String(body.action ?? "");
  let p: Patch = {};

  switch (action) {
    case "start":
      if (s.status !== "lobby") throw new HttpError(409, "already_started");
      await shuffleGroups(env, s.code, 0);
      p = { status: "live", round: 0, q_index: 0, phase: "groups" };
      break;

    case "next":
      if (phase === "lobby") return masterAction(env, code, { action: "start" });
      if (phase === "groups") p = { phase: "intro" };
      else if (phase === "intro") p = await openOrBoard(env, s, 0);
      else if (phase === "open") p = { phase: "locked", ends_at: null };
      else if (phase === "locked") return masterAction(env, code, { action: "reveal" });
      else if (phase === "reveal") p = await openOrBoard(env, s, s.q_index + 1);
      else if (phase === "leaderboard") {
        // the next round that has questions (an empty category, e.g. no challenges, is skipped)
        const next = (await playableRounds(env, s.code)).find((r) => r > s.round);
        if (next === undefined || s.round >= LAST_ROUND) p = { phase: "podium", status: "finished" };
        else {
          await shuffleGroups(env, s.code, next); // new groups every round [GR-3]
          p = { phase: "groups", round: next, q_index: 0 };
        }
      } else throw new HttpError(409, "quiz_finished");
      break;

    case "lock":
      if (phase !== "open") throw new HttpError(409, "not_open");
      p = { phase: "locked", ends_at: null };
      break;

    case "reveal": {
      if (!isQuestionPhase(phase)) throw new HttpError(409, "no_question");
      const q = (await roundQuestions(env, s.code, s.round))[s.q_index];
      if (q) await autoScore(env, s.code, q);
      p = { phase: "reveal", ends_at: null, timer_ends_at: null };
      break;
    }

    case "back":
      if (phase === "groups") p = s.round === 0 ? { phase: "lobby", status: "lobby" } : { phase: "leaderboard", round: [...(await playableRounds(env, s.code))].reverse().find((r) => r < s.round) ?? s.round - 1 };
      else if (phase === "intro") p = { phase: "groups" };
      else if (phase === "open") p = s.q_index > 0 ? { phase: "reveal", q_index: s.q_index - 1, ends_at: null } : { phase: "intro", ends_at: null };
      else if (phase === "locked") p = { phase: "open", ends_at: null }; // reopened without a time limit
      else if (phase === "reveal") p = { phase: "locked" }; // scores stay
      else if (phase === "leaderboard") {
        const qs = await roundQuestions(env, s.code, s.round);
        p = qs.length ? { phase: "reveal", q_index: qs.length - 1 } : { phase: "intro" };
      } else if (phase === "podium") p = { phase: "leaderboard", status: "live" };
      else throw new HttpError(409, "cannot_go_back");
      break;

    case "skip": {
      if (!isQuestionPhase(phase)) throw new HttpError(409, "no_question");
      const q = (await roundQuestions(env, s.code, s.round))[s.q_index];
      if (q) await env.DB.prepare("INSERT OR IGNORE INTO session_skips (session, question_id) VALUES (?, ?)").bind(s.code, q.id).run();
      p = await openOrBoard(env, s, s.q_index); // same index = the next question now
      break;
    }

    case "pause":
      p = { paused: 1 };
      break;
    case "resume":
      p = { paused: 0 };
      break;
    case "board":
      p = { board: body.on ? 1 : 0 };
      break;
    case "timer": {
      const sec = Number(body.seconds ?? 0);
      if (!(sec >= 0 && sec <= 600)) throw new HttpError(400, "bad_seconds");
      p = { timer_ends_at: sec ? new Date(Date.now() + sec * 1000).toISOString() : null };
      break;
    }
    case "poll": {
      const ms = Number(body.ms);
      if (!(ms >= 1000 && ms <= 10_000)) throw new HttpError(400, "bad_poll_ms");
      p = { poll_ms: ms };
      break;
    }
    case "finish":
      p = { phase: "podium", status: "finished", ends_at: null, timer_ends_at: null, board: 0 };
      break;
    case "regroup": {
      if (s.status === "lobby") throw new HttpError(409, "not_started");
      await shuffleGroups(env, s.code, s.round);
      break;
    }
    default:
      throw new HttpError(400, "unknown_action");
  }
  if (p.phase && p.phase !== "leaderboard") p.board = p.board ?? 0;
  await patch(env, s.code, p);
  if (!Object.keys(p).length) await bumpVersion(env, s.code);
  return masterView(env, code);
}

// ---------------------------------------------------------------- master view: GET /master/s/:code

export async function masterView(env: Env, code: string) {
  const s = (await mustSession(env, code)) as Session;
  const phase = effectivePhase(s);
  const [qs, groups, board, players] = await Promise.all([
    roundQuestions(env, s.code, s.round),
    s.status === "lobby" ? Promise.resolve([] as GroupRow[]) : roundGroups(env, s.code, s.round),
    cachedBoard(env, s),
    env.DB.prepare("SELECT id, name, is_bot, last_seen FROM players WHERE session = ? ORDER BY created_at")
      .bind(s.code)
      .all<{ id: string; name: string; is_bot: number; last_seen: string | null }>(),
  ]);
  const q = isQuestionPhase(phase) ? qs[s.q_index] : undefined;
  let answers: AnswerRow[] = [];
  if (q) {
    const r = await env.DB.prepare(
      "SELECT group_no, slot, value_json, points, auto, updated_at, by_player FROM answers WHERE session = ? AND question_id = ? ORDER BY group_no, slot",
    )
      .bind(s.code, q.id)
      .all<AnswerRow>();
    answers = r.results;
  }
  const groupNos = [...new Set(groups.map((g) => g.group_no))];
  const assignments = await sessionAssignments(env, s.code);
  return {
    assignments,
    session: sessionSummary(s, phase, await playableRounds(env, s.code)),
    qIndex: s.q_index,
    roundQuestions: qs, // full, with answers: master only
    question: q ?? null,
    players: players.results.map((p) => ({ id: p.id, name: p.name, isBot: !!p.is_bot, lastSeen: p.last_seen })),
    groups: groupNos.map((no) => ({
      no,
      members: groups.filter((g) => g.group_no === no).map((g) => ({ id: g.player_id, name: g.name, slot: g.slot, isBot: !!g.is_bot })),
    })),
    answers: answers.map((a) => ({
      groupNo: a.group_no,
      slot: a.slot,
      value: a.value_json ? JSON.parse(a.value_json) : null,
      points: a.points,
      auto: a.auto,
      updatedAt: a.updated_at,
    })),
    leaderboard: board,
    votes: q?.answer?.vote ? await voteBoard(env, s.code, q.id) : null,
    chugs: Object.fromEntries(
      (
        await env.DB.prepare("SELECT player_id, CAST(ROUND(SUM(points) / 20) AS INTEGER) AS n FROM adjustments WHERE session = ? AND note = '🍺 chug' AND player_id IS NOT NULL GROUP BY player_id")
          .bind(s.code)
          .all<{ player_id: string; n: number }>()
      ).results.map((r) => [r.player_id, r.n]),
    ),
  };
}

// ---------------------------------------------------------------- voting on answers (text questions with answer.vote)

/** Every player's answer + its votes; anonymous (no names) so it can go on the big screen.
 *  `key` identifies the answer (its row's slot). Team score = the sum over the team's answers. */
async function voteBoard(env: Env, code: string, qid: string) {
  const [ans, votes] = await Promise.all([
    env.DB.prepare("SELECT group_no, slot, value_json FROM answers WHERE session = ? AND question_id = ? AND value_json IS NOT NULL ORDER BY group_no, updated_at")
      .bind(code, qid)
      .all<{ group_no: number; slot: string; value_json: string }>(),
    env.DB.prepare("SELECT target, COUNT(*) AS n FROM votes WHERE session = ? AND question_id = ? GROUP BY target")
      .bind(code, qid)
      .all<{ target: string; n: number }>(),
  ]);
  return ans.results
    .map((a) => ({
      groupNo: a.group_no,
      key: `${a.group_no}:${a.slot}`,
      text: String(JSON.parse(a.value_json).text ?? ""),
      votes: votes.results.find((v) => v.target === `${a.group_no}:${a.slot}`)?.n ?? 0,
    }))
    .filter((a) => a.text.trim());
}

/** PUT /s/:code/vote {questionId, key}: during the reveal, for an answer from another team. */
export async function castVote(env: Env, code: string, player: PlayerRow, body: Record<string, unknown>) {
  const s = (await mustSession(env, code)) as Session;
  if (effectivePhase(s) !== "reveal") throw new HttpError(409, "not_voting_now");
  const q = (await roundQuestions(env, s.code, s.round))[s.q_index];
  if (!q || q.id !== body.questionId || !q.answer?.vote) throw new HttpError(409, "not_voting_now");
  const g = await env.DB.prepare("SELECT group_no FROM groups WHERE session = ? AND round = ? AND player_id = ?")
    .bind(s.code, s.round, player.id)
    .first<{ group_no: number }>();
  const target = (await voteBoard(env, s.code, q.id)).find((o) => o.key === body.key);
  if (!target) throw new HttpError(400, "bad_vote");
  if (g && g.group_no === target.groupNo) throw new HttpError(403, "not_your_own_team");
  await env.DB.prepare(
    `INSERT INTO votes (session, question_id, player_id, group_no, target, created_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(session, question_id, player_id) DO UPDATE SET group_no = excluded.group_no, target = excluded.target, created_at = excluded.created_at`,
  )
    .bind(s.code, q.id, player.id, target.groupNo, target.key, nowIso())
    .run();
  await bumpVersion(env, s.code);
  return { ok: true };
}

// ---------------------------------------------------------------- presenter: GET /s/:code/screen [D-6, D-7]

export async function screenView(env: Env, code: string) {
  const s = (await mustSession(env, code)) as Session;
  const phase = effectivePhase(s);
  const [groups, board] = await Promise.all([
    s.status === "lobby" ? Promise.resolve([] as GroupRow[]) : roundGroups(env, s.code, s.round),
    cachedBoard(env, s),
  ]);
  const out: Record<string, unknown> = { session: sessionSummary(s, phase, await playableRounds(env, s.code)) };
  if (phase === "lobby") out.players = board.map((b) => b.name);
  if (phase === "groups") {
    const nos = [...new Set(groups.map((g) => g.group_no))];
    out.groups = nos.map((no) => groups.filter((g) => g.group_no === no).map((g) => g.name));
  }
  if (phase === "leaderboard" || phase === "podium" || s.board)
    out.leaderboard = board.map(({ name, points, rank }) => ({ name, points, rank }));
  if (isQuestionPhase(phase)) {
    const qs = await roundQuestions(env, s.code, s.round);
    const q = qs[s.q_index];
    if (q) {
      out.question = publicQuestionView(q, "screen", phase, s.q_index, qs.length);
      const solo = q.answerSlot === "solo";
      const { results } = await env.DB.prepare(
        `SELECT DISTINCT ${solo ? "slot" : "group_no"} FROM answers WHERE session = ? AND question_id = ? AND value_json IS NOT NULL`,
      )
        .bind(s.code, q.id)
        .all();
      out.answered = { groups: results.length, of: solo ? groups.length : new Set(groups.map((g) => g.group_no)).size, players: solo };
      // songs: no song list on the big screen — each phone shows its own song + fasit at the reveal
      if (phase === "reveal" && q.answer?.vote) out.votes = await voteBoard(env, s.code, q.id);
    }
  }
  return out;
}

// ---------------------------------------------------------------- manual scoring + adjustments [SC-3, SC-6]

export async function setScore(env: Env, code: string, body: Record<string, unknown>) {
  const s = await mustSession(env, code);
  const qid = String(body.questionId ?? "");
  const groupNo = Number(body.groupNo);
  let slot = body.slot === "A" || body.slot === "B" ? body.slot : "*";
  if (typeof body.slot === "string" && body.slot.length > 2) {
    // solo/vote row: the slot is a player id in this quiz
    const p = await env.DB.prepare("SELECT id FROM players WHERE session = ? AND id = ?").bind(s.code, body.slot).first<{ id: string }>();
    if (!p) throw new HttpError(400, "bad_slot");
    slot = p.id;
  }
  const points = body.points === null ? null : Number(body.points);
  if (!qid || !Number.isInteger(groupNo)) throw new HttpError(400, "bad_score");
  if (points !== null && !(points >= -100 && points <= 100)) throw new HttpError(400, "bad_points");
  const round = Number.isInteger(body.round) ? (body.round as number) : s.round;
  await env.DB.prepare(
    `INSERT INTO answers (session, question_id, round, group_no, slot, value_json, updated_at, points, auto)
     VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 0)
     ON CONFLICT(session, question_id, group_no, slot) DO UPDATE SET points = excluded.points, auto = 0`,
  )
    .bind(s.code, qid, round, groupNo, slot, nowIso(), points)
    .run();
  await bumpVersion(env, s.code);
  return { ok: true };
}

export async function addAdjustment(env: Env, code: string, body: Record<string, unknown>) {
  const s = await mustSession(env, code);
  const points = Number(body.points);
  if (!(points >= -100 && points <= 100) || points === 0) throw new HttpError(400, "bad_points");
  const playerId = typeof body.playerId === "string" ? body.playerId : null;
  const groupNo = Number.isInteger(body.groupNo) ? (body.groupNo as number) : null;
  if (!playerId && groupNo === null) throw new HttpError(400, "player_or_group_required");
  await env.DB.prepare(
    "INSERT INTO adjustments (session, player_id, round, group_no, points, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  )
    .bind(s.code, playerId, playerId ? null : s.round, playerId ? null : groupNo, points, String(body.note ?? "").slice(0, 100), nowIso())
    .run();
  await bumpVersion(env, s.code);
  return { ok: true };
}
