// The question bank: CRUD, reorder, export/import (design.md §3, §10) [QM-1, QM-3, S-6]
import {
  CATEGORIES,
  TYPES_BY_CATEGORY,
  type AnswerSlot,
  type Category,
  type Part,
  type Question,
  type QuestionBankExport,
  type QuestionType,
} from "../../shared/types";
import { HttpError, newId, nowIso } from "./util";

type Row = {
  id: string;
  category: Category;
  sort: number;
  active: number;
  type: QuestionType;
  shared_json: string;
  part_a_json: string | null;
  part_b_json: string | null;
  answer_slot: AnswerSlot;
  options_json: string | null;
  answer_json: string | null;
  points: number;
  time_limit_s: number | null;
  clip_s?: number | null;
};

const parse = <T>(s: string | null): T | null => (s ? (JSON.parse(s) as T) : null);

export const fromRow = (r: Row): Question => ({
  id: r.id,
  category: r.category,
  sort: r.sort,
  active: !!r.active,
  type: r.type,
  shared: parse<Part>(r.shared_json) ?? {},
  partA: parse<Part>(r.part_a_json),
  partB: parse<Part>(r.part_b_json),
  answerSlot: r.answer_slot,
  options: parse<string[]>(r.options_json),
  answer: parse(r.answer_json),
  points: r.points,
  timeLimitS: r.time_limit_s,
  clipS: r.clip_s ?? null,
});

const bad = (msg: string): never => {
  throw new HttpError(400, "invalid_question", msg);
};
const str = (v: unknown, field: string, max = 1000) => {
  if (typeof v !== "string") bad(`${field} must be text`);
  if ((v as string).length > max) bad(`${field} is too long (max ${max})`);
  return (v as string).trim();
};

function part(v: unknown, field: string): Part | null {
  if (v === null || v === undefined) return null;
  if (typeof v !== "object") bad(`${field} must be an object`);
  const p = v as Record<string, unknown>;
  const out: Part = {};
  if (p.text !== undefined && p.text !== "") out.text = str(p.text, `${field}.text`);
  if (p.image !== undefined && p.image !== "") {
    const url = str(p.image, `${field}.image`, 500);
    if (!/^https?:\/\//.test(url)) bad(`${field}.image must be an http(s) URL`);
    out.image = url;
  }
  if (p.showsOptions) out.showsOptions = true;
  return out;
}

/** Validates and normalises an incoming question (create, update or import). */
export function validateQuestion(input: Record<string, unknown>, id: string): Question {
  const category = input.category as Category;
  if (!CATEGORIES.includes(category)) bad(`category must be one of ${CATEGORIES.join(", ")}`);
  const type = input.type as QuestionType;
  if (!TYPES_BY_CATEGORY[category].includes(type))
    bad(`type for ${category} must be one of ${TYPES_BY_CATEGORY[category].join(", ")}`);

  const shared = part(input.shared, "shared") ?? {};
  if (!shared.text && !shared.image) bad("shared.text (or an image) is required");
  const partA = part(input.partA, "partA");
  const partB = part(input.partB, "partB");
  if (!!partA !== !!partB) bad("a split question needs both partA and partB");

  const songish = type === "song" || type === "songtext";
  const answerSlot = (input.answerSlot ?? (songish ? "pass" : "any")) as AnswerSlot;
  if (!["A", "B", "any", "each", "pass", "solo"].includes(answerSlot)) bad("answerSlot must be A, B, any, each, pass or solo");
  if (answerSlot === "solo" && (songish || type === "challenge")) bad("answerSlot solo is for choice, number and text questions");
  if (type === "song" && answerSlot !== "each" && answerSlot !== "pass") bad("song questions use answerSlot each or pass");
  if (type === "songtext" && answerSlot !== "pass") bad("songtext questions use answerSlot pass");
  if (!songish && (answerSlot === "each" || answerSlot === "pass")) bad("answerSlot each/pass is only for song questions");

  let options: string[] | null = null;
  if (type === "choice") {
    if (!Array.isArray(input.options)) bad("choice questions need options");
    options = (input.options as unknown[]).map((o, i) => str(o, `options[${i}]`, 200));
    if (options.length < 2 || options.length > 6) bad("choice questions need 2–6 options");
    if (options.some((o) => !o)) bad("options cannot be empty");
  }

  const a = (input.answer ?? null) as Record<string, unknown> | null;
  let answer: Question["answer"] = null;
  if (a !== null) {
    if (typeof a !== "object") bad("answer must be an object");
    answer = {};
    if (a.correct !== undefined && a.correct !== null && a.correct !== "") answer.correct = a.correct as number | string;
    if (Array.isArray(a.aliases)) answer.aliases = a.aliases.map((x, i) => str(x, `aliases[${i}]`, 200)).filter(Boolean);
    if (a.note) answer.note = str(a.note, "answer.note");
    if (a.vote && type === "text") answer.vote = true;
  }
  if (type === "choice") {
    const c = answer?.correct;
    if (!Number.isInteger(c) || (c as number) < 0 || (c as number) >= options!.length)
      bad("choice answer.correct must be the index of the right option");
  }
  if (type === "number" && typeof answer?.correct !== "number") bad("number answer.correct must be a number");
  if (type === "text" && !answer?.vote && answerSlot !== "solo" && typeof answer?.correct !== "string")
    bad("text answer.correct must be text (or answer.vote = true)");

  const points = input.points === undefined ? 1 : Number(input.points);
  if (!(points > 0 && points <= 100)) bad("points must be between 0 and 100");
  const tl = input.timeLimitS;
  const timeLimitS = tl === undefined || tl === null || tl === "" ? null : Number(tl);
  if (timeLimitS !== null && !(Number.isInteger(timeLimitS) && timeLimitS >= 5 && timeLimitS <= 600))
    bad("timeLimitS must be 5–600 seconds");

  const cs = input.clipS;
  const clipS = cs === undefined || cs === null || cs === "" || !songish ? null : Number(cs);
  if (clipS !== null && !(Number.isInteger(clipS) && clipS >= 3 && clipS <= 30)) bad("clipS must be 3–30 seconds");

  return {
    clipS,
    id,
    category,
    sort: Number.isFinite(Number(input.sort)) ? Number(input.sort) : 0,
    active: input.active === undefined ? true : !!input.active,
    type,
    shared,
    partA,
    partB,
    answerSlot,
    options,
    answer,
    points,
    timeLimitS,
  };
}

const upsert = (env: Env, q: Question) =>
  env.DB.prepare(
    `INSERT INTO questions (id, category, sort, active, type, shared_json, part_a_json, part_b_json,
                            answer_slot, options_json, answer_json, points, time_limit_s, clip_s, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET category = excluded.category, sort = excluded.sort, active = excluded.active,
       type = excluded.type, shared_json = excluded.shared_json, part_a_json = excluded.part_a_json,
       part_b_json = excluded.part_b_json, answer_slot = excluded.answer_slot, options_json = excluded.options_json,
       answer_json = excluded.answer_json, points = excluded.points, time_limit_s = excluded.time_limit_s,
       clip_s = excluded.clip_s, updated_at = excluded.updated_at`,
  ).bind(
    q.id,
    q.category,
    q.sort,
    q.active ? 1 : 0,
    q.type,
    JSON.stringify(q.shared),
    q.partA ? JSON.stringify(q.partA) : null,
    q.partB ? JSON.stringify(q.partB) : null,
    q.answerSlot,
    q.options ? JSON.stringify(q.options) : null,
    q.answer ? JSON.stringify(q.answer) : null,
    q.points,
    q.timeLimitS,
    q.clipS ?? null,
    nowIso(),
  );

/** All questions in play order: category order, then sort. Includes answers: master only! */
export async function allQuestions(env: Env): Promise<Question[]> {
  const { results } = await env.DB.prepare("SELECT * FROM questions ORDER BY sort, id").all<Row>();
  const order = (c: Category) => CATEGORIES.indexOf(c);
  return results.map(fromRow).sort((a, b) => order(a.category) - order(b.category) || a.sort - b.sort);
}

export async function getQuestion(env: Env, id: string): Promise<Question> {
  const r = await env.DB.prepare("SELECT * FROM questions WHERE id = ?").bind(id).first<Row>();
  if (!r) throw new HttpError(404, "unknown_question");
  return fromRow(r);
}

export async function createQuestion(env: Env, body: Record<string, unknown>) {
  const q = validateQuestion(body, newId(10));
  if (body.sort === undefined) {
    const max = await env.DB.prepare("SELECT MAX(sort) AS m FROM questions WHERE category = ?")
      .bind(q.category)
      .first<{ m: number | null }>();
    q.sort = (max?.m ?? 0) + 10;
  }
  await upsert(env, q).run();
  return q;
}

export async function updateQuestion(env: Env, id: string, body: Record<string, unknown>) {
  const existing = await getQuestion(env, id);
  const q = validateQuestion({ ...existing, ...body }, id);
  await upsert(env, q).run();
  return q;
}

export async function deleteQuestion(env: Env, id: string) {
  await getQuestion(env, id);
  await env.DB.prepare("DELETE FROM questions WHERE id = ?").bind(id).run();
  return { deleted: id };
}

/** POST /master/questions/reorder {ids: [...]} → sort = 10, 20, 30… in the given order. */
export async function reorderQuestions(env: Env, body: { ids?: unknown }) {
  if (!Array.isArray(body.ids) || body.ids.some((x) => typeof x !== "string")) bad("ids must be a list of ids");
  const ids = body.ids as string[];
  if (ids.length) {
    await env.DB.batch(ids.map((id, i) => env.DB.prepare("UPDATE questions SET sort = ? WHERE id = ?").bind((i + 1) * 10, id)));
  }
  return { ok: true, count: ids.length };
}

export async function exportQuestions(env: Env): Promise<QuestionBankExport> {
  return { format: "julebord-quiz/questions@1", exportedAt: nowIso(), questions: await allQuestions(env) };
}

/** POST /master/questions/import {questions, mode: 'merge'|'replace'}: all-or-nothing [QM-3, T-4]. */
export async function importQuestions(env: Env, body: { questions?: unknown; mode?: unknown }) {
  if (!Array.isArray(body.questions)) bad("questions must be a list");
  const mode = body.mode === "replace" ? "replace" : "merge";
  const list = (body.questions as Record<string, unknown>[]).map((q, i) => {
    try {
      const id = typeof q.id === "string" && /^[a-z0-9-]{1,40}$/.test(q.id) ? q.id : newId(10);
      return validateQuestion(q, id);
    } catch (e) {
      throw new HttpError(400, "invalid_question", `question #${i + 1}: ${(e as Error).message}`);
    }
  });
  const stmts = list.map((q) => upsert(env, q));
  if (mode === "replace") stmts.unshift(env.DB.prepare("DELETE FROM questions"));
  if (stmts.length) await env.DB.batch(stmts);
  return { imported: list.length, mode };
}
