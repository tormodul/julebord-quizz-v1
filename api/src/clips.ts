// Song library (Spotify previews), manual assignment per phone, and the hidden audio proxy
// (design.md §6.1 + §14) [Q-4, Q-4a, Q-4b, Q-4e, Q-6]
import type { PlayerRow } from "./auth";
import { clipSlotFor, effectivePhase, roundQuestions } from "./flow";
import { bumpVersion, mustSession } from "./sessions";
import { fetchTrack, parseTrackId } from "./spotify";
import { HttpError, newId } from "./util";

type ClipRow = { id: string; title: string; artist: string; spotify_id: string | null; spotify_url: string | null; cover_url: string | null; preview_url: string | null; duration_s: number | null; start_s: number | null; play_s: number | null; answer: string | null };
const toClip = (r: ClipRow) => ({ id: r.id, title: r.title, artist: r.artist, spotifyId: r.spotify_id, spotifyUrl: r.spotify_url, coverUrl: r.cover_url, durationS: r.duration_s, startS: r.start_s, playS: r.play_s, answer: r.answer });

export async function listClips(env: Env) {
  const { results } = await env.DB.prepare("SELECT * FROM clips ORDER BY artist COLLATE NOCASE, title COLLATE NOCASE").all<ClipRow>();
  return { clips: results.map(toClip) };
}

/** POST /master/clips {links: "one Spotify link per line"} → looks each up and adds it (skips duplicates). */
export async function addClips(env: Env, body: { links?: unknown }) {
  const lines = String(body.links ?? "")
    .split(/[\s,]+/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) throw new HttpError(400, "no_links");
  if (lines.length > 60) throw new HttpError(400, "too_many", "Maks 60 lenker om gangen");
  const added: unknown[] = [];
  const errors: { input: string; error: string }[] = [];
  for (const input of lines) {
    const id = parseTrackId(input);
    if (!id) {
      errors.push({ input, error: "Ikke en Spotify-låtlenke" });
      continue;
    }
    const existing = await env.DB.prepare("SELECT * FROM clips WHERE spotify_id = ?").bind(id).first<ClipRow>();
    if (existing) {
      added.push({ ...toClip(existing), existed: true });
      continue;
    }
    try {
      const t = await fetchTrack(id);
      const clipId = newId(16);
      await env.DB.prepare(
        "INSERT INTO clips (id, title, artist, spotify_id, spotify_url, cover_url, preview_url, duration_s) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      )
        .bind(clipId, t.title, t.artist, id, `https://open.spotify.com/track/${id}`, t.coverUrl, t.previewUrl, t.durationS)
        .run();
      added.push({ id: clipId, title: t.title, artist: t.artist, spotifyId: id, coverUrl: t.coverUrl });
    } catch (e) {
      errors.push({ input, error: e instanceof HttpError ? e.message : "Ukjent feil" });
    }
  }
  return { added, errors };
}

/** PUT /master/clips/:id {title?, artist?, answer?, startS?, playS?}: what scoring compares against + timing. */
export async function updateClip(env: Env, id: string, body: Record<string, unknown>) {
  const c = await env.DB.prepare("SELECT * FROM clips WHERE id = ?").bind(id).first<ClipRow>();
  if (!c) throw new HttpError(404, "unknown_clip");
  const txt = (v: unknown, old: string) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : old);
  const opt = (k: string, old: string | null) => (k in body ? (typeof body[k] === "string" && (body[k] as string).trim() ? (body[k] as string).trim().slice(0, 200) : null) : old);
  const num = (k: string, old: number | null, min: number, max: number) => {
    if (!(k in body)) return old;
    if (body[k] === null || body[k] === "") return null;
    const n = Number(body[k]);
    if (!Number.isFinite(n) || n < min || n > max) throw new HttpError(400, "bad_" + k);
    return n;
  };
  const n = {
    title: txt(body.title, c.title),
    artist: txt(body.artist, c.artist),
    answer: opt("answer", c.answer),
    start_s: num("startS", c.start_s, 0, 29),
    play_s: num("playS", c.play_s, 3, 30),
  };
  await env.DB.prepare("UPDATE clips SET title = ?, artist = ?, answer = ?, start_s = ?, play_s = ? WHERE id = ?")
    .bind(n.title, n.artist, n.answer, n.start_s, n.play_s, id)
    .run();
  return toClip({ ...c, ...n });
}

export async function deleteClip(env: Env, id: string) {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM clip_assignments WHERE clip_id = ?").bind(id),
    env.DB.prepare("DELETE FROM clips WHERE id = ?").bind(id),
  ]);
  return { deleted: id };
}

/** PUT /master/s/:code/assignments {questionId, groupNo, slot, clipId|null} [Q-4e]. */
export async function setAssignment(env: Env, code: string, body: Record<string, unknown>) {
  const s = await mustSession(env, code);
  const questionId = String(body.questionId ?? "");
  const groupNo = Number(body.groupNo);
  const slot = body.slot === "A" || body.slot === "B" || body.slot === "P" ? body.slot : null; // P = the group's song ("pass")
  if (!questionId || !Number.isInteger(groupNo) || !slot) throw new HttpError(400, "bad_assignment");
  if (body.clipId === null || body.clipId === "") {
    await env.DB.prepare("DELETE FROM clip_assignments WHERE session = ? AND question_id = ? AND group_no = ? AND slot = ?")
      .bind(s.code, questionId, groupNo, slot)
      .run();
  } else {
    const clip = await env.DB.prepare("SELECT id FROM clips WHERE id = ?").bind(String(body.clipId)).first();
    if (!clip) throw new HttpError(404, "unknown_clip");
    await env.DB.prepare(
      `INSERT INTO clip_assignments (session, question_id, round, group_no, slot, clip_id) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(session, question_id, group_no, slot) DO UPDATE SET clip_id = excluded.clip_id, round = excluded.round`,
    )
      .bind(s.code, questionId, s.round, groupNo, slot, String(body.clipId))
      .run();
  }
  if ("answer" in body && body.clipId !== null && body.clipId !== "") {
    const answer = typeof body.answer === "string" && body.answer.trim() ? body.answer.trim().slice(0, 200) : null;
    await env.DB.prepare("UPDATE clip_assignments SET answer = ? WHERE session = ? AND question_id = ? AND group_no = ? AND slot = ?")
      .bind(answer, s.code, questionId, groupNo, slot)
      .run();
  }
  await bumpVersion(env, s.code);
  return { ok: true };
}

/** All assignments of a session, with song info: master only. */
export async function sessionAssignments(env: Env, code: string) {
  const { results } = await env.DB.prepare(
    `SELECT a.question_id AS questionId, a.round, a.group_no AS groupNo, a.slot, a.clip_id AS clipId, COALESCE(a.answer, c.answer) AS answer, c.title, c.artist
       FROM clip_assignments a JOIN clips c ON c.id = a.clip_id WHERE a.session = ?`,
  )
    .bind(code)
    .all();
  return results;
}

async function streamPreview(env: Env, clipId: string): Promise<Response> {
  const c = await env.DB.prepare("SELECT * FROM clips WHERE id = ?").bind(clipId).first<ClipRow>();
  if (!c) throw new HttpError(404, "unknown_clip");
  let res = c.preview_url ? await fetch(c.preview_url) : null;
  if ((!res || !res.ok) && c.spotify_id) {
    // preview links can change: look the track up again
    const t = await fetchTrack(c.spotify_id);
    await env.DB.prepare("UPDATE clips SET preview_url = ? WHERE id = ?").bind(t.previewUrl, c.id).run();
    res = await fetch(t.previewUrl);
  }
  if (!res || !res.ok) throw new HttpError(502, "preview_unavailable");
  // Nothing about the song in the response: generic type, no name, not cached [Q-4a]
  return new Response(res.body, { headers: { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" } });
}

/** GET /master/clips/:id/audio: the master's preview ▶. */
export const masterClipAudio = (env: Env, id: string) => streamPreview(env, id);

/** GET /s/:code/clip: the phone's own clip for the open question, nothing else [Q-4b]. */
export async function playerClip(env: Env, code: string, player: PlayerRow): Promise<Response> {
  const s = await mustSession(env, code);
  const phase = effectivePhase(s as never);
  if (phase !== "open" && phase !== "locked") throw new HttpError(404, "no_clip_now");
  const q = (await roundQuestions(env, s.code, s.round))[s.q_index];
  if (!q) throw new HttpError(404, "no_clip_now");
  const g = await env.DB.prepare("SELECT group_no, slot FROM groups WHERE session = ? AND round = ? AND player_id = ?")
    .bind(s.code, s.round, player.id)
    .first<{ group_no: number; slot: string }>();
  const mySlot = g ? clipSlotFor(q, g.slot as never) : null;
  if (!g || !mySlot) throw new HttpError(404, "no_clip_for_you");
  const a = await env.DB.prepare("SELECT clip_id FROM clip_assignments WHERE session = ? AND question_id = ? AND group_no = ? AND slot = ?")
    .bind(s.code, q.id, g.group_no, mySlot)
    .first<{ clip_id: string }>();
  if (!a) throw new HttpError(404, "no_clip_for_you");
  return streamPreview(env, a.clip_id);
}
