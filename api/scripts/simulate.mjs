#!/usr/bin/env node
// Full-session simulation against any environment [T-6, AT-15].
//   MASTER_PIN=… node scripts/simulate.mjs http://localhost:8787
//   (or: set -a && source .secrets.local && set +a && MASTER_PIN=$TEST_MASTER_PIN npm run simulate -- <test-url>)
// Prints ✓/✗ per check, cleans up after itself, exits non-zero on any failure.
// Safe on LIVE: only touches its own session and questions whose ids start with "sim-".

const API = (process.argv[2] ?? "http://localhost:8787").replace(/\/$/, "");
const PIN = process.env.MASTER_PIN;
if (!PIN) {
  console.error("Set MASTER_PIN (see api/.secrets.local)");
  process.exit(2);
}
const ORIGIN = "http://localhost:5173";

let pass = 0;
let fail = 0;
const failures = [];
function check(name, ok, detail = "") {
  if (ok) {
    pass++;
    console.log(`  ✓ ${name}`);
  } else {
    fail++;
    failures.push(name);
    console.log(`  ✗ ${name}${detail ? `  → ${detail}` : ""}`);
  }
}
const section = (t) => console.log(`\n▸ ${t}`);

async function call(method, path, { body, token, origin = ORIGIN } = {}) {
  const headers = { Origin: origin };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  let data = null;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data, headers: res.headers };
}
const M = (method, path, body) => call(method, path, { body, token: PIN });

const cleanup = { session: null, questions: new Set() };

async function main() {
  console.log(`Simulating against ${API}`);

  section("Health + auth");
  const h = await call("GET", "/");
  check("health responds", h.status === 200 && h.data?.ok, JSON.stringify(h.data));
  const env = h.data?.env;
  console.log(`    (environment: ${env})`);
  const wrong = await call("GET", "/master/whoami", { token: "definitely-wrong" });
  check("wrong master PIN → 401", wrong.status === 401, String(wrong.status));
  const none = await call("GET", "/master/sessions");
  check("no master PIN → 401", none.status === 401, String(none.status));
  const who = await M("GET", "/master/whoami");
  check("correct master PIN → 200", who.status === 200, String(who.status));

  section("CORS");
  const pre = await call("OPTIONS", "/s/ABCDE/join", { origin: ORIGIN });
  check("allowed origin gets CORS headers", pre.headers.get("access-control-allow-origin") === ORIGIN);
  const evil = await call("GET", "/", { origin: "https://evil.example" });
  check("other origins get no CORS header", !evil.headers.get("access-control-allow-origin"));

  section("Sessions [S-1, S-2, L-6]");
  const created = await M("POST", "/master/sessions");
  const code = created.data?.code;
  cleanup.session = code;
  check("create session → code", created.status === 200 && typeof code === "string", JSON.stringify(created.data));
  check("code is 5 chars without look-alikes", /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/.test(code ?? ""), code);
  const second = await M("POST", "/master/sessions");
  check("a second session gets a different code", second.data?.code && second.data.code !== code);
  if (second.data?.code) await M("DELETE", `/master/sessions/${second.data.code}`);
  const list = await M("GET", "/master/sessions");
  check("session list includes it", list.data?.sessions?.some((s) => s.code === code));
  const info = await call("GET", `/s/${code}`);
  check("public check: exists + joinable", info.data?.exists === true && info.data?.joinable === true);
  const lower = await call("GET", `/s/${code.toLowerCase()}`);
  check("code is case-insensitive [L-7]", lower.data?.exists === true);
  const nope = await call("GET", "/s/ZZZZZ");
  check("unknown code → exists:false", nope.data?.exists === false);
  const junk = await call("GET", "/s/0O1IL");
  check("look-alike/invalid code → exists:false", junk.data?.exists === false);

  section("Joining [L-8, L-9, A-2]");
  const names = ["Tormod", "Bot-Nissen", "Bot-Rudolf", "Bot-Blitzen", "Bot-Komet", "Bot-Danser", "Bot-Prancer", "Bot-Kupid"];
  const players = [];
  for (const name of names) {
    const r = await call("POST", `/s/${code}/join`, { body: { name } });
    if (r.status === 200) players.push(r.data);
    else check(`join ${name}`, false, `${r.status} ${JSON.stringify(r.data)}`);
  }
  check("8 players joined", players.length === 8, String(players.length));
  check("each player gets an id + token", players.every((p) => p.playerId && p.token?.length >= 32));
  check("tokens are unique", new Set(players.map((p) => p.token)).size === players.length);
  const dup = await call("POST", `/s/${code}/join`, { body: { name: "tormod" } });
  check("duplicate name (any case) → 409", dup.status === 409, String(dup.status));
  const empty = await call("POST", `/s/${code}/join`, { body: { name: "   " } });
  check("empty name → 400", empty.status === 400, String(empty.status));
  const long = await call("POST", `/s/${code}/join`, { body: { name: "x".repeat(40) } });
  check("too long name → 400", long.status === 400, String(long.status));
  const badCode = await call("POST", "/s/ZZZZZ/join", { body: { name: "Ola" } });
  check("join with unknown code → 404", badCode.status === 404, String(badCode.status));
  const list2 = await M("GET", "/master/sessions");
  check("master sees 8 players", list2.data?.sessions?.find((s) => s.code === code)?.players === 8);

  section("Question bank [QM-1, QM-3]");
  const q = await M("POST", "/master/questions", {
    category: "basic",
    type: "choice",
    shared: { text: "sim: Hva heter reinsdyret med rød nese?" },
    partA: { text: "Du har spørsmålet" },
    partB: { text: "Du har alternativene", showsOptions: true },
    answerSlot: "B",
    options: ["Rudolf", "Komet", "Blitzen"],
    answer: { correct: 0 },
    points: 1,
  });
  check("create split choice question", q.status === 200 && q.data?.id, JSON.stringify(q.data));
  const qid = q.data?.id;
  if (qid) cleanup.questions.add(qid);

  const invalid = [
    ["choice without answer", { category: "basic", type: "choice", shared: { text: "x" }, options: ["a", "b"] }],
    ["song in basic", { category: "basic", type: "song", shared: { text: "x" } }],
    ["only partA", { category: "basic", type: "text", shared: { text: "x" }, partA: { text: "a" }, answer: { correct: "y" } }],
    ["one option", { category: "basic", type: "choice", shared: { text: "x" }, options: ["a"], answer: { correct: 0 } }],
    ["no text", { category: "basic", type: "text", shared: {}, answer: { correct: "y" } }],
    ["bad time limit", { category: "basic", type: "text", shared: { text: "x" }, answer: { correct: "y" }, timeLimitS: 2 }],
  ];
  for (const [label, body] of invalid) {
    const r = await M("POST", "/master/questions", body);
    check(`rejects: ${label} → 400`, r.status === 400, `${r.status} ${JSON.stringify(r.data)}`);
    if (r.data?.id) cleanup.questions.add(r.data.id);
  }

  const upd = await M("PUT", `/master/questions/${qid}`, { points: 2, timeLimitS: 30 });
  check("update question", upd.status === 200 && upd.data?.points === 2 && upd.data?.timeLimitS === 30);
  const song = await M("POST", "/master/questions", { category: "music", type: "song", shared: { text: "sim: Hvilken sang er dette?" } });
  check("create song question (answerSlot defaults to each)", song.status === 200 && song.data?.answerSlot === "each");
  if (song.data?.id) cleanup.questions.add(song.data.id);
  const ch = await M("POST", "/master/questions", { category: "challenge", type: "challenge", shared: { text: "sim: Bygg et tårn av servietter" }, timeLimitS: 60 });
  check("create challenge", ch.status === 200);
  if (ch.data?.id) cleanup.questions.add(ch.data.id);

  const exp = await M("GET", "/master/questions/export");
  const ids = exp.data?.questions?.map((x) => x.id) ?? [];
  check("export contains the questions", exp.data?.format === "julebord-quiz/questions@1" && ids.includes(qid));
  const order = exp.data?.questions?.map((x) => x.category) ?? [];
  const catIdx = (c) => ["basic", "music", "challenge"].indexOf(c);
  check("export is in category order", order.every((c, i) => i === 0 || catIdx(order[i - 1]) <= catIdx(c)));

  const imp = await M("POST", "/master/questions/import", {
    mode: "merge",
    questions: [{ id: "sim-import-1", category: "basic", type: "number", shared: { text: "sim: Hvor mange?" }, answer: { correct: 42 } }],
  });
  check("import (merge)", imp.status === 200 && imp.data?.imported === 1, JSON.stringify(imp.data));
  cleanup.questions.add("sim-import-1");
  const badImp = await M("POST", "/master/questions/import", { mode: "merge", questions: [{ category: "nope" }] });
  check("import is validated → 400", badImp.status === 400);

  const reo = await M("POST", "/master/questions/reorder", { ids: ["sim-import-1", qid] });
  check("reorder", reo.status === 200 && reo.data?.count === 2);

  section("Leaks [QM-2]");
  const pub = await call("GET", `/s/${code}`);
  check("public session info has no questions or answers", !JSON.stringify(pub.data).includes("Rudolf"));
  const noAuthQ = await call("GET", "/master/questions");
  check("question bank needs the master PIN", noAuthQ.status === 401);
}

async function doCleanup() {
  section("Cleanup");
  for (const id of cleanup.questions) await M("DELETE", `/master/questions/${id}`);
  const left = await M("GET", "/master/questions");
  check("sim questions deleted", !(left.data?.questions ?? []).some((x) => cleanup.questions.has(x.id)));
  if (cleanup.session) {
    const del = await M("DELETE", `/master/sessions/${cleanup.session}`);
    const gone = await call("GET", `/s/${cleanup.session}`);
    check("session deleted [NF-8]", del.status === 200 && gone.data?.exists === false);
  }
}

try {
  await main();
} catch (e) {
  check("simulation ran without crashing", false, e.stack ?? String(e));
} finally {
  await doCleanup().catch((e) => check("cleanup", false, String(e)));
  console.log(`\n${fail ? "❌" : "✅"} ${pass} passed, ${fail} failed`);
  if (fail) console.log("Failed:\n - " + failures.join("\n - "));
  process.exit(fail ? 1 : 0);
}
