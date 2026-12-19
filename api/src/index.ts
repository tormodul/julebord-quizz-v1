// Julebord Quiz API: Cloudflare Worker + D1 (design.md §2, §10).
// Routes: /s/:code/... (players + screen), /master/... (MASTER_PIN).
import { requireMaster, requirePlayer } from "./auth";
import { addAdjustment, castVote, masterAction, masterView, playerView, screenView, setScore, submitAnswer } from "./flow";
import { setGroups } from "./groups";
import { addClips, deleteClip, listClips, masterClipAudio, playerClip, setAssignment, updateClip } from "./clips";
import { addBots, botsAnswer, resetSession } from "./testing";
import {
  createQuestion,
  deleteQuestion,
  exportQuestions,
  allQuestions,
  importQuestions,
  reorderQuestions,
  updateQuestion,
} from "./questions";
import { createSession, deleteSession, joinSession, listSessions, mustSession, sessionInfo } from "./sessions";
import { HttpError, corsHeaders, json, readJson } from "./util";

type Handler = (ctx: { req: Request; env: Env; params: Record<string, string> }) => Promise<unknown>;
type Route = { method: string; pattern: RegExp; keys: string[]; master: boolean; handler: Handler };

const routes: Route[] = [];
function route(method: string, path: string, handler: Handler, opts: { master?: boolean } = {}) {
  const keys: string[] = [];
  const pattern = new RegExp(
    "^" + path.replace(/:(\w+)/g, (_, k) => (keys.push(k), "([^/]+)")) + "/?$",
  );
  routes.push({ method, pattern, keys, master: !!opts.master, handler });
}
const master = { master: true };

// ---------- health ----------
route("GET", "/", async ({ env }) => ({ ok: true, service: "julebord-quiz-api", env: env.ENV_NAME }));

// ---------- public / players ----------
route("GET", "/s/:code", async ({ env, params }) => sessionInfo(env, params.code));
route("POST", "/s/:code/join", async ({ req, env, params }) => joinSession(env, params.code, await readJson(req)));
route("GET", "/s/:code/me", async ({ req, env, params }) => {
  const s = await mustSession(env, params.code);
  return playerView(env, s.code, await requirePlayer(req, env, s.code));
});
route("PUT", "/s/:code/answer", async ({ req, env, params }) => {
  const s = await mustSession(env, params.code);
  return submitAnswer(env, s.code, await requirePlayer(req, env, s.code), await readJson(req, 4096));
});
route("GET", "/s/:code/screen", async ({ env, params }) => screenView(env, params.code));
route("PUT", "/s/:code/vote", async ({ req, env, params }) => {
  const s = await mustSession(env, params.code);
  return castVote(env, s.code, await requirePlayer(req, env, s.code), await readJson(req));
});
route("GET", "/s/:code/clip", async ({ req, env, params }) => {
  const s = await mustSession(env, params.code);
  return playerClip(env, s.code, await requirePlayer(req, env, s.code));
});

// ---------- quizmaster ----------
route("GET", "/master/whoami", async ({ env }) => ({ ok: true, env: env.ENV_NAME }), master);
route("GET", "/master/sessions", async ({ env }) => listSessions(env), master);
route("POST", "/master/sessions", async ({ env }) => createSession(env), master);
route("GET", "/master/s/:code", async ({ env, params }) => masterView(env, params.code), master);
route("POST", "/master/s/:code/action", async ({ req, env, params }) => masterAction(env, params.code, await readJson(req)), master);
route("POST", "/master/s/:code/groups", async ({ req, env, params }) => {
  const s = await mustSession(env, params.code);
  const body = await readJson<{ action?: string; groups?: unknown }>(req);
  if (body.action === "shuffle") return masterAction(env, s.code, { action: "regroup" });
  await setGroups(env, s.code, s.round, body.groups);
  return masterView(env, s.code);
}, master);
route("PUT", "/master/s/:code/assignments", async ({ req, env, params }) => setAssignment(env, params.code, await readJson(req)), master);
route("GET", "/master/clips", async ({ env }) => listClips(env), master);
route("POST", "/master/clips", async ({ req, env }) => addClips(env, await readJson(req)), master);
route("PUT", "/master/clips/:id", async ({ req, env, params }) => updateClip(env, params.id, await readJson(req)), master);
route("DELETE", "/master/clips/:id", async ({ env, params }) => deleteClip(env, params.id), master);
route("GET", "/master/clips/:id/audio", async ({ env, params }) => masterClipAudio(env, params.id), master);
route("PUT", "/master/s/:code/score", async ({ req, env, params }) => setScore(env, params.code, await readJson(req)), master);
route("POST", "/master/s/:code/adjust", async ({ req, env, params }) => addAdjustment(env, params.code, await readJson(req)), master);
// TEST/local only
route("POST", "/master/s/:code/bots", async ({ req, env, params }) => addBots(env, params.code, await readJson(req)), master);
route("POST", "/master/s/:code/bots/answer", async ({ env, params }) => botsAnswer(env, params.code), master);
route("POST", "/master/s/:code/reset", async ({ env, params }) => resetSession(env, params.code), master);
route("DELETE", "/master/sessions/:code", async ({ env, params }) => deleteSession(env, params.code), master);

route("GET", "/master/questions", async ({ env }) => ({ questions: await allQuestions(env) }), master);
route("POST", "/master/questions", async ({ req, env }) => createQuestion(env, await readJson(req)), master);
route("GET", "/master/questions/export", async ({ env }) => exportQuestions(env), master);
route("POST", "/master/questions/import", async ({ req, env }) => importQuestions(env, await readJson(req, 2_000_000)), master);
route("POST", "/master/questions/reorder", async ({ req, env }) => reorderQuestions(env, await readJson(req)), master);
route("PUT", "/master/questions/:id", async ({ req, env, params }) => updateQuestion(env, params.id, await readJson(req)), master);
route("DELETE", "/master/questions/:id", async ({ env, params }) => deleteQuestion(env, params.id), master);

async function handle(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url);
  let pathMatched = false;
  for (const r of routes) {
    const m = url.pathname.match(r.pattern);
    if (!m) continue;
    pathMatched = true;
    if (r.method !== req.method) continue;
    const params = Object.fromEntries(r.keys.map((k, i) => [k, decodeURIComponent(m[i + 1])]));
    if (r.master) await requireMaster(req, env);
    const out = await r.handler({ req, env, params });
    return out instanceof Response ? out : json(out);
  }
  throw new HttpError(pathMatched ? 405 : 404, pathMatched ? "method_not_allowed" : "not_found");
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const cors = corsHeaders(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    let res: Response;
    try {
      res = await handle(req, env);
    } catch (e) {
      if (e instanceof HttpError) {
        res = json({ error: e.code, message: e.message }, e.status);
      } else {
        console.error("unhandled", e);
        res = json({ error: "server_error" }, 500);
      }
    }
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors)) headers.set(k, v);
    return new Response(res.body, { status: res.status, headers });
  },
} satisfies ExportedHandler<Env>;
