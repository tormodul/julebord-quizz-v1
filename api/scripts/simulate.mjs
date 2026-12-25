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

let env = "?";
const cleanup = { session: null, flowSession: null, extraSessions: [], questions: new Set() };

async function main() {
  console.log(`Simulating against ${API}`);

  section("Health + auth");
  const h = await call("GET", "/");
  check("health responds", h.status === 200 && h.data?.ok, JSON.stringify(h.data));
  env = h.data?.env;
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
  check("create song question (answerSlot defaults to pass)", song.status === 200 && song.data?.answerSlot === "pass");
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


// ============================================================ the live flow [F-*, GR-*, SP-*, SC-*]
const SECRET = "SIMSECRET";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Checks a player/screen response for leaks before the reveal [QM-2, AT-10]. */
function noLeak(label, data) {
  const s = JSON.stringify(data);
  return check(`no leak: ${label}`, !s.includes(SECRET) && !/"correct":/.test(s), s.slice(0, 200));
}

async function flow() {
  section("Flow setup: sim questions + 7 players");
  const mk = async (body) => {
    const r = await M("POST", "/master/questions", body);
    if (r.status !== 200) throw new Error(`create question failed: ${JSON.stringify(r.data)}`);
    cleanup.questions.add(r.data.id);
    return r.data;
  };
  const qChoice = await mk({
    category: "basic", type: "choice", shared: { text: "sim: Reinsdyret med rød nese?" },
    partA: { text: "Du har spørsmålet: hvem har rød nese?" }, partB: { text: "Du har alternativene", showsOptions: true },
    answerSlot: "B", options: ["Rudolf", "Komet", "Blitzen"], answer: { correct: 0, note: `${SECRET}-note` }, sort: 100001,
  });
  const qNumber = await mk({ category: "basic", type: "number", shared: { text: "sim: Hvor mange?" }, answer: { correct: 42 }, sort: 100002 });
  const qText = await mk({ category: "basic", type: "text", shared: { text: "sim: Fritekst" }, answer: { correct: `${SECRET}-text` }, sort: 100003 });
  const qSkip = await mk({ category: "basic", type: "text", shared: { text: "sim: Hoppes over" }, answer: { correct: "x" }, sort: 100004 });
  const qTimed = await mk({ category: "basic", type: "text", shared: { text: "sim: Tidsbegrenset" }, answer: { correct: "y" }, timeLimitS: 5, sort: 100005 });
  const qSong = await mk({ category: "music", type: "song", answerSlot: "each", shared: { text: "sim: Hvilken sang?" }, sort: 100001 });
  const qPass = await mk({ category: "music", type: "song", shared: { text: "sim: Én spiller, én svarer" }, sort: 100002 });
  const qCat = await mk({ category: "music", type: "songtext", shared: { text: "sim: Hvilket sted handler låta om?" }, clipS: 10, sort: 100003 });
  const qVote = await mk({ category: "music", type: "text", shared: { text: "sim: Hvem vinner OL?" }, answer: { vote: true }, sort: 100004 });
  const qSolo = await mk({ category: "music", type: "text", answerSlot: "solo", shared: { text: "sim: LIVE – hvilken låt?" }, answer: { correct: "Stille natt / Silent night" }, sort: 100005 });
  const qChallenge = await mk({ category: "challenge", type: "challenge", shared: { text: "sim: Bygg et tårn" }, sort: 100001 });

  const code = (await M("POST", "/master/sessions")).data.code;
  cleanup.flowSession = code;
  const P = [];
  for (const name of ["Tormod", "Ola", "Per", "Pål", "Espen", "Askeladd", "Nils"]) {
    P.push((await call("POST", `/s/${code}/join`, { body: { name } })).data);
  }
  check("7 players joined", P.every((p) => p?.token), JSON.stringify(P.map((p) => p?.name)));
  const me = (p) => call("GET", `/s/${code}/me`, { token: p.token });
  const screen = () => call("GET", `/s/${code}/screen`);
  const act = (action, extra = {}) => M("POST", `/master/s/${code}/action`, { action, ...extra });
  const answer = (p, questionId, value) => call("PUT", `/s/${code}/answer`, { token: p.token, body: { questionId, value } });
  const mv = async () => (await M("GET", `/master/s/${code}`)).data;
  /** Press Next until the given question is open (other bank questions are passed through). */
  async function openQuestion(qid) {
    for (let i = 0; i < 60; i++) {
      const v = await mv();
      if (v.session.phase === "open" && v.question?.id === qid) return v;
      if (v.session.phase === "podium") break;
      await act("next");
    }
    throw new Error(`never reached question ${qid}`);
  }
  async function toPhase(phase) {
    for (let i = 0; i < 80; i++) {
      const v = await mv();
      if (v.session.phase === phase) return v;
      await act("next");
    }
    throw new Error(`never reached phase ${phase}`);
  }

  const lobby = await me(P[0]);
  check("lobby: phase + player list", lobby.data?.session?.phase === "lobby" && lobby.data?.players?.length === 7);
  const noTok = await call("GET", `/s/${code}/me`);
  check("/me without token → 401", noTok.status === 401);
  const other = await call("GET", `/s/${code}/me`, { token: "nope" });
  check("/me with a wrong token → 401", other.status === 401);

  section("Round 1 · groups [GR-1, GR-4, GR-5]");
  await act("start");
  const views = await Promise.all(P.map(me));
  const groups = new Map();
  views.forEach((v, i) => {
    const g = v.data.group;
    if (g) groups.set(g.no, [...(groups.get(g.no) ?? []), { p: P[i], slot: g.slot }]);
  });
  const sizes = [...groups.values()].map((g) => g.length).sort();
  check("groups are 2 + 2 + 3", JSON.stringify(sizes) === "[2,2,3]", JSON.stringify(sizes));
  check("phones show phase 'groups' + mates", views.every((v) => v.data.session.phase === "groups" && v.data.group?.mates?.length >= 1));
  check("exactly one slot C", views.filter((v) => v.data.group?.slot === "C").length === 1);
  const scr = await screen();
  check("screen lists the groups", scr.data?.groups?.length === 3);
  const roles = {};
  for (const [no, members] of groups) for (const m of members) roles[`${no}${m.slot}`] = m.p;
  const trioNo = [...groups.entries()].find(([, m]) => m.length === 3)[0];
  const pairNos = [...groups.keys()].filter((n) => n !== trioNo);
  const playerCredits = {}; // expected points per player name

  section("Split choice question [SP-1..SP-5, AT-4]");
  await act("next"); // intro
  check("intro phase", (await me(P[0])).data.session.phase === "intro");
  await openQuestion(qChoice.id);
  const vA = (await me(roles[`${trioNo}A`])).data;
  const vB = (await me(roles[`${trioNo}B`])).data;
  const vC = (await me(roles[`${trioNo}C`])).data;
  const vS = (await screen()).data;
  check("A sees part A, no options, can't answer", vA.question?.part?.text?.includes("spørsmålet") && !vA.question.options && !vA.question.canAnswer);
  check("B sees part B + options, answers", vB.question?.part?.text?.includes("alternativene") && vB.question.options?.length === 3 && vB.question.canAnswer);
  check("C sees no part and can't answer", vC.question && !vC.question.part && !vC.question.canAnswer && !vC.question.options);
  check("screen: shared text only (no parts, no options) [AT-13]", vS.question?.shared?.text && !vS.question.part && !vS.question.options);
  for (const [l, d] of [["A", vA], ["B", vB], ["C", vC], ["screen", vS]]) noLeak(`choice/${l}`, d);
  const rA = await answer(roles[`${trioNo}A`], qChoice.id, { choice: 0 });
  check("A can't submit (answerSlot B) → 403", rA.status === 403, String(rA.status));
  const rC = await answer(roles[`${trioNo}C`], qChoice.id, { choice: 0 });
  check("C can't submit → 403", rC.status === 403);
  const rWrongQ = await answer(roles[`${trioNo}B`], qNumber.id, { number: 1 });
  check("answer to a non-current question → 409", rWrongQ.status === 409);
  const rBad = await answer(roles[`${trioNo}B`], qChoice.id, { choice: 9 });
  check("invalid option → 400", rBad.status === 400);
  check("trio B answers right", (await answer(roles[`${trioNo}B`], qChoice.id, { choice: 1 })).status === 200);
  check("…and changes it (last write wins)", (await answer(roles[`${trioNo}B`], qChoice.id, { choice: 0 })).status === 200);
  await answer(roles[`${pairNos[0]}B`], qChoice.id, { choice: 2 }); // wrong
  await answer(roles[`${pairNos[1]}B`], qChoice.id, { choice: 0 }); // right
  const seenByA = (await me(roles[`${trioNo}A`])).data;
  check("group mates see the saved answer [SP-5]", seenByA.answer?.value?.choice === 0);
  const scrA = (await screen()).data;
  check("screen: answered 3/3", scrA.answered?.groups === 3 && scrA.answered?.of === 3, JSON.stringify(scrA.answered));
  await act("lock");
  check("locked: answers rejected → 409", (await answer(roles[`${trioNo}B`], qChoice.id, { choice: 1 })).status === 409);
  noLeak("locked/B", (await me(roles[`${trioNo}B`])).data);
  await act("reveal");
  const rev = (await me(roles[`${trioNo}C`])).data;
  check("reveal: correct answer shown", rev.question?.correct === 0 && rev.session.phase === "reveal");
  check("reveal: C's group got the points", rev.groupPoints === 1, String(rev.groupPoints));
  const mvc = await mv();
  check("auto-score: right=1, wrong=0", mvc.answers.find((a) => a.groupNo === pairNos[0])?.points === 0 && mvc.answers.find((a) => a.groupNo === pairNos[1])?.points === 1);
  // manual override sticks through a second reveal [SC-3]
  await M("PUT", `/master/s/${code}/score`, { questionId: qChoice.id, groupNo: pairNos[0], points: 0.5 });
  await act("back");
  await act("reveal");
  check("manual score survives re-reveal", (await mv()).answers.find((a) => a.groupNo === pairNos[0])?.points === 0.5);
  const board1 = (await mv()).leaderboard;
  const trioNames = groups.get(trioNo).map((m) => m.p.name);
  check("all 3 trio members credited (incl. C) [GR-6]", trioNames.every((n) => board1.find((b) => b.name === n)?.points === 1));

  section("Number: closest wins, ties share [SC-2]");
  await openQuestion(qNumber.id);
  await answer(roles[`${trioNo}A`], qNumber.id, { number: "40" }); // diff 2 (string → number)
  await answer(roles[`${pairNos[0]}B`], qNumber.id, { number: 44 }); // diff 2
  await answer(roles[`${pairNos[1]}A`], qNumber.id, { number: 100 });
  await act("reveal");
  const mvn = await mv();
  const pts = (no) => mvn.answers.find((a) => a.groupNo === no)?.points;
  check("both closest get the point, the far one doesn't", pts(trioNo) === 1 && pts(pairNos[0]) === 1 && pts(pairNos[1]) === 0, JSON.stringify(mvn.answers.map((a) => [a.groupNo, a.points])));

  section("Text: manual scoring, pause, skip, time limit");
  await openQuestion(qText.id);
  noLeak("text/open", (await me(roles[`${trioNo}A`])).data);
  await act("pause");
  check("paused: phones see it [F-7]", (await me(P[0])).data.session.paused === true);
  check("paused: answers rejected", (await answer(roles[`${trioNo}A`], qText.id, { text: "hei" })).status === 409);
  await act("resume");
  check("resumed: answer accepted", (await answer(roles[`${trioNo}A`], qText.id, { text: "julenissen" })).status === 200);
  await act("reveal");
  check("text is not auto-scored", (await mv()).answers.find((a) => a.groupNo === trioNo)?.points === null);
  await M("PUT", `/master/s/${code}/score`, { questionId: qText.id, groupNo: trioNo, points: 1 });
  await openQuestion(qSkip.id);
  await act("skip");
  const afterSkip = await mv();
  check("skip moves on [QM-4]", afterSkip.question?.id !== qSkip.id && !afterSkip.roundQuestions.some((q) => q.id === qSkip.id));
  await openQuestion(qTimed.id);
  check("time limit sets endsAt [Q-10]", !!(await me(P[0])).data.session.endsAt);
  await sleep(5600);
  check("expired → effectively locked", (await me(P[0])).data.session.phase === "locked");
  check("expired → answers rejected", (await answer(roles[`${trioNo}A`], qTimed.id, { text: "for sent" })).status === 409);
  await act("board", { on: true });
  check("leaderboard overlay any time [F-4]", Array.isArray((await me(P[0])).data.leaderboard));
  await act("board", { on: false });

  section("Round 2 · reshuffle + music [GR-3, Q-4]");
  await toPhase("leaderboard");
  check("round-end leaderboard on phones", Array.isArray((await me(P[0])).data.leaderboard));
  const cBefore = (await Promise.all(P.map(me))).find((v) => v.data.group?.slot === "C").data.me.name;
  const totalsBefore = Object.fromEntries((await mv()).leaderboard.map((b) => [b.name, b.points]));
  await act("next"); // → groups round 2
  const v2 = await Promise.all(P.map(me));
  check("round 2 + new groups", v2.every((v) => v.data.session.round === 1 && v.data.group));
  const cAfter = v2.find((v) => v.data.group?.slot === "C").data.me.name;
  check("a different player is C [GR-10]", cAfter !== cBefore, `${cBefore} → ${cAfter}`);
  const pairs1 = new Set([...groups.values()].flatMap((g) => g.flatMap((a) => g.filter((b) => b !== a).map((b) => a.p.name + "|" + b.p.name))));
  const repeats = v2.filter((v) => v.data.group.mates.some((m) => pairs1.has(v.data.me.name + "|" + m.name))).length;
  check("no repeated pairs after reshuffle", repeats === 0, `${repeats} players repeat a mate`);
  const totalsAfter = Object.fromEntries((await mv()).leaderboard.map((b) => [b.name, b.points]));
  check("totals carry over the reshuffle [AT-8]", JSON.stringify(totalsBefore) === JSON.stringify(totalsAfter));
  await openQuestion(qSong.id);
  const sv = await Promise.all(P.map(me));
  const songA = sv.find((v) => v.data.group?.slot === "A");
  const songC = sv.find((v) => v.data.group?.slot === "C");
  check("song: A and B can answer, C can't", songA.data.question.canAnswer && !songC.data.question.canAnswer);
  check("song: no clip assigned → available false", songA.data.clip?.available === false);
  const gA = songA.data.group.no;
  const pA = P.find((p) => p.name === songA.data.me.name);
  const pB = P.find((p) => p.name === sv.find((v) => v.data.group?.no === gA && v.data.group.slot === "B").data.me.name);

  section("Hidden songs via Spotify previews [Q-4a, Q-4b, Q-4e]");
  const added = await M("POST", "/master/clips", { links: "https://open.spotify.com/track/2xApGjvGHM3xrawfnArFzD\nnot-a-link" });
  const clip = added.data?.added?.[0];
  check("Spotify link → title + artist looked up", clip?.title === "The Santa Claus Boogie" && clip?.artist === "The Tractors", JSON.stringify(added.data));
  check("bad link → per-line error", added.data?.errors?.length === 1);
  if (clip && !clip.existed) cleanup.clips = [clip.id];
  const as = await M("PUT", `/master/s/${code}/assignments`, { questionId: qSong.id, groupNo: gA, slot: "A", clipId: clip?.id });
  check("assign song to group A phone", as.status === 200, JSON.stringify(as.data));
  check("master sees the assignment", (await mv()).assignments.some((x) => x.groupNo === gA && x.slot === "A" && x.title === clip?.title));
  const meA = (await me(pA)).data;
  check("A: clip available, key set", meA.clip?.available === true && !!meA.clip.key);
  check("A's view has no song name in it", !JSON.stringify(meA).toLowerCase().includes("santa"));
  check("B (nothing assigned): not available", (await me(pB)).data.clip?.available === false);
  const aud = await fetch(`${API}/s/${code}/clip`, { headers: { Authorization: `Bearer ${pA.token}` } });
  const buf = new Uint8Array(await aud.arrayBuffer());
  check("A gets plain audio", aud.status === 200 && aud.headers.get("content-type") === "audio/mpeg" && buf.length > 100000, `${aud.status} ${buf.length}`);
  check("audio is not cacheable", aud.headers.get("cache-control") === "no-store");
  check("no title in the audio bytes", !Buffer.from(buf).toString("latin1").toLowerCase().includes("santa"));
  const pC = P.find((p) => p.name === songC.data.me.name);
  check("C phone gets no clip", (await fetch(`${API}/s/${code}/clip`, { headers: { Authorization: `Bearer ${pC.token}` } })).status === 404);
  check("B phone gets no clip", (await fetch(`${API}/s/${code}/clip`, { headers: { Authorization: `Bearer ${pB.token}` } })).status === 404);
  check("no token → no clip", (await fetch(`${API}/s/${code}/clip`)).status === 401);
  await answer(pA, qSong.id, { artist: "Tractors", title: "Santa Claus Boogie" });

  await answer(pB, qSong.id, { artist: "Mariah", title: "All I Want" });
  const songRows = (await mv()).answers.filter((a) => a.groupNo === gA);
  check("each phone answers its own song (2 rows) [Q-4]", songRows.length === 2 && songRows.some((r) => r.slot === "A") && songRows.some((r) => r.slot === "B"));
  check("A only sees its own song answer", (await me(pA)).data.answer?.value?.title === "Santa Claus Boogie");
  await toPhase("reveal");
  const rows = (await mv()).answers.filter((a) => a.groupNo === gA);
  check("correct artist+title → full points at reveal", rows.find((r) => r.slot === "A")?.points > 0, JSON.stringify(rows));
  check("no clip after the question is revealed", (await fetch(`${API}/s/${code}/clip`, { headers: { Authorization: `Bearer ${pA.token}` } })).status === 404);

  section("One phone plays, the other answers + song → category [Q-4]");
  const clipFor = (p) => fetch(`${API}/s/${code}/clip`, { headers: { Authorization: `Bearer ${p.token}` } }).then((r) => r.status);
  const v1 = await openQuestion(qPass.id);
  const plays1 = v1.question.plays;
  check("pass question: one phone plays", plays1 === "A" || plays1 === "B", String(plays1));
  const [player1, answerer1] = plays1 === "A" ? [pA, pB] : [pB, pA];
  const pv = (await me(player1)).data;
  const av = (await me(answerer1)).data;
  check("playing phone: plays, can't answer", pv.clip?.plays === true && !pv.question.canAnswer);
  check("other phone: answers, doesn't play", av.clip?.plays === false && av.question.canAnswer);
  check("playing phone can't submit", (await answer(player1, qPass.id, { artist: "x", title: "y" })).status === 403);
  await M("PUT", `/master/s/${code}/assignments`, { questionId: qPass.id, groupNo: gA, slot: "P", clipId: clip?.id });
  check("playing phone gets the audio", (await clipFor(player1)) === 200);
  check("answering phone gets no audio", (await clipFor(answerer1)) === 404);
  await answer(answerer1, qPass.id, { artist: "The Tractors", title: "Santa Claus Boogie" });
  check("answer shared with the group", (await me(player1)).data.answer?.value?.title === "Santa Claus Boogie");
  await toPhase("reveal");
  check("pass: right artist+title → points", (await mv()).answers.find((a) => a.groupNo === gA)?.points > 0);
  check("pass: song shown to both phones at reveal", (await me(player1)).data.song?.title === clip?.title && (await me(answerer1)).data.song?.title === clip?.title);

  const v2c = await openQuestion(qCat.id);
  check("next pass question swaps who plays", v2c.question.plays && v2c.question.plays !== plays1, `${plays1} → ${v2c.question.plays}`);
  const [player2, answerer2] = v2c.question.plays === "A" ? [pA, pB] : [pB, pA];
  check("songtext: answerer gets a text answer", (await me(answerer2)).data.question.canAnswer && !(await me(player2)).data.question.canAnswer);
  const set2 = await M("PUT", `/master/s/${code}/assignments`, { questionId: qCat.id, groupNo: gA, slot: "P", clipId: clip?.id, answer: "Nordpolen / North Pole" });
  check("assign song + expected answer", set2.status === 200 && (await mv()).assignments.some((a) => a.questionId === qCat.id && a.answer === "Nordpolen / North Pole"));
  check("answer not visible to phones before reveal", !JSON.stringify((await me(answerer2)).data).includes("Nordpolen"));
  check("songtext: playing phone gets the audio", (await clipFor(player2)) === 200);
  check("clip length from the question (10 s)", (await me(player2)).data.clip?.lengthS === 10);
  await M("PUT", `/master/clips/${clip?.id}`, { startS: 5, playS: 20, answer: "Nordpolen" });
  const pc = (await me(player2)).data.clip;
  check("per-song start + length override", pc?.startS === 5 && pc?.lengthS === 20, JSON.stringify(pc));
  await M("PUT", `/master/clips/${clip?.id}`, { startS: clip?.startS ?? "", playS: clip?.playS ?? "", answer: clip?.answer ?? "" }); // restore (may be a real song)
  await answer(answerer2, qCat.id, { text: "north pol" });
  await toPhase("reveal");
  check("songtext: typo-tolerant match on any alternative → points", (await mv()).answers.find((a) => a.groupNo === gA)?.points === 1);
  check("songtext: expected answer shown at reveal", (await me(answerer2)).data.song?.answer === "Nordpolen / North Pole");
  const scrCat = (await call("GET", `/s/${code}/screen`)).data;
  check("screen does NOT list the songs at reveal", !scrCat.songs && !JSON.stringify(scrCat).includes("Nordpolen"));

  section("Polling shortcut: unchanged → tiny reply (read savings, 25 Dec)");
  {
    const cur = (await me(pA)).data.session;
    const q = `v=${cur.version}&ph=${cur.phase}`;
    const u1 = await call("GET", `/s/${code}/me?${q}`, { token: pA.token });
    check("phone: same version → {unchanged}", u1.data?.unchanged === true && !u1.data.question, JSON.stringify(u1.data).slice(0, 120));
    check("screen: same version → {unchanged}", (await call("GET", `/s/${code}/screen?${q}`)).data?.unchanged === true);
    check("master: same version → {unchanged}", (await M("GET", `/master/s/${code}?${q}`)).data?.unchanged === true);
    check("wrong phase → full view", !(await call("GET", `/s/${code}/me?v=${cur.version}&ph=lobby`, { token: pA.token })).data?.unchanged);
    await M("POST", `/master/s/${code}/adjust`, { playerId: pA.playerId, points: 1, note: "sim shortcut" });
    const after = await call("GET", `/s/${code}/me?${q}`, { token: pA.token });
    check("after a change → full view with new points", !after.data?.unchanged && after.data?.session.version > cur.version);
    const b1 = (await mv()).leaderboard.find((b) => b.name === pA.name).points;
    await M("POST", `/master/s/${code}/adjust`, { playerId: pA.playerId, points: -1, note: "sim shortcut" });
    check("cached leaderboard follows every change", (await mv()).leaderboard.find((b) => b.name === pA.name).points === b1 - 1);
    check("unknown token still 401 with ?v", (await call("GET", `/s/${code}/me?${q}`, { token: "x".repeat(40) })).status === 401);
  }

  section("Voting on answers (OL question)");
  await openQuestion(qVote.id);
  const vv = await Promise.all(P.map(me));
  const oth = vv.find((v) => v.data.group && v.data.group.no !== gA && v.data.group.slot !== "C");
  const pOther = P.find((p) => p.name === oth.data.me.name);
  check("vote question flagged before reveal", (await me(pA)).data.question.vote === true);
  await answer(pA, qVote.id, { text: "Curling-kongen" });
  await answer(pB, qVote.id, { text: "Skihopp-sjefen" });
  await answer(pOther, qVote.id, { text: "Sprint-helten" });
  const mvA = (await mv()).answers.filter((a) => a.groupNo === gA);
  check("each player writes their own answer", mvA.length === 2 && mvA.every((a) => a.slot !== "*"), JSON.stringify(mvA));
  check("a phone only sees its own answer", (await me(pB)).data.answer?.value?.text === "Skihopp-sjefen");
  const pCv = P.find((p) => p.name === vv.find((v) => v.data.group?.slot === "C")?.data.me.name);
  if (pCv) check("phone C can answer a vote question", (await me(pCv)).data.question.canAnswer === true);
  check("no voting before the reveal", (await call("PUT", `/s/${code}/vote`, { token: pA.token, body: { questionId: qVote.id, key: "x" } })).status === 409);
  await toPhase("reveal");
  const va = (await me(pA)).data.vote;
  check("phone sees only other teams' answers", va?.options.length >= 1 && va.options.every((o) => !o.key.startsWith(`${gA}:`)), JSON.stringify(va));
  const own = (await mv()).votes.find((v) => v.groupNo === gA);
  check("can't vote for own team (teammate's answer)", (await call("PUT", `/s/${code}/vote`, { token: pA.token, body: { questionId: qVote.id, key: own.key } })).status === 403);
  const sprint = (await mv()).votes.find((v) => v.text === "Sprint-helten");
  check("vote for another team's answer", (await call("PUT", `/s/${code}/vote`, { token: pA.token, body: { questionId: qVote.id, key: sprint.key } })).status === 200);
  await call("PUT", `/s/${code}/vote`, { token: pB.token, body: { questionId: qVote.id, key: sprint.key } });
  check("master sees votes per answer", (await mv()).votes?.find((v) => v.key === sprint.key)?.votes === 2);
  const scrV = (await call("GET", `/s/${code}/screen`)).data;
  check("screen shows answers + votes, no names", scrV.votes?.some((v) => v.text === "Sprint-helten" && v.votes === 2) && !JSON.stringify(scrV.votes).includes(pA.name));

  section("Solo question (live music): everyone alone, no team");
  await openQuestion(qSolo.id);
  if (pCv) check("solo: phone C can answer", (await me(pCv)).data.question.canAnswer === true);
  check("solo: A and B both can answer", (await me(pA)).data.question.canAnswer && (await me(pB)).data.question.canAnswer);
  await answer(pA, qSolo.id, { text: "stile natt" });
  await answer(pB, qSolo.id, { text: "Jingle bells" });
  check("solo: a phone only sees its own answer", (await me(pB)).data.answer?.value?.text === "Jingle bells");
  check("screen counts players for solo", (await call("GET", `/s/${code}/screen`)).data.answered?.players === true);
  const preSolo = Object.fromEntries((await mv()).leaderboard.map((b) => [b.name, b.points]));
  await toPhase("reveal");
  const postSolo = Object.fromEntries((await mv()).leaderboard.map((b) => [b.name, b.points]));
  check("solo: right answer (typo) → points to that player only", postSolo[pA.name] === preSolo[pA.name] + 1 && postSolo[pB.name] === preSolo[pB.name], `${preSolo[pA.name]}→${postSolo[pA.name]}, ${preSolo[pB.name]}→${postSolo[pB.name]}`);
  check("solo: nobody else got points", Object.keys(postSolo).filter((n) => postSolo[n] !== preSolo[n]).length === 1);
  check("solo: phone shows own points", (await me(pA)).data.groupPoints === 1 && (await me(pB)).data.groupPoints === 0);
  await M("PUT", `/master/s/${code}/score`, { questionId: qSolo.id, groupNo: gA, slot: pB.playerId, points: 0.5 });
  const manSolo = Object.fromEntries((await mv()).leaderboard.map((b) => [b.name, b.points]));
  check("solo: master scores one person by hand", manSolo[pB.name] === preSolo[pB.name] + 0.5 && manSolo[pA.name] === postSolo[pA.name]);
  check("score with an unknown player slot → 400", (await M("PUT", `/master/s/${code}/score`, { questionId: qSolo.id, groupNo: gA, slot: "nobody-here", points: 1 })).status === 400);

  section("Round 3 · challenge, timer, bonus, podium [Q-7, Q-8, SC-6, SC-7]");
  await toPhase("leaderboard");
  await act("next");
  const v3 = await Promise.all(P.map(me));
  const cRound3 = v3.find((v) => v.data.group?.slot === "C").data.me.name;
  check("round 3: a third different C", ![cBefore, cAfter].includes(cRound3), `${cBefore}, ${cAfter}, ${cRound3}`);
  await openQuestion(qChallenge.id);
  const chv = (await me(P[0])).data;
  check("challenge: nobody answers on the phone", !chv.question.canAnswer);
  check("challenge answer attempt → 403", (await answer(P[0], qChallenge.id, { text: "x" })).status === 403);
  await act("timer", { seconds: 60 });
  check("timer visible on phones", !!(await me(P[0])).data.session.timerEndsAt);
  const g3 = (await mv()).groups;
  const preChallenge = Object.fromEntries((await mv()).leaderboard.map((b) => [b.name, b.points]));
  await M("PUT", `/master/s/${code}/score`, { questionId: qChallenge.id, groupNo: g3[0].no, points: 2 });
  const postChallenge = Object.fromEntries((await mv()).leaderboard.map((b) => [b.name, b.points]));
  check("challenge points credited to every group member", g3[0].members.every((m) => postChallenge[m.name] === preChallenge[m.name] + 2));
  check("…and to nobody else", Object.keys(postChallenge).filter((n) => postChallenge[n] !== preChallenge[n]).length === g3[0].members.length);
  const bonusTo = P[6];
  const before = (await mv()).leaderboard.find((b) => b.name === bonusTo.name).points;
  await M("POST", `/master/s/${code}/adjust`, { playerId: bonusTo.playerId, points: 3, note: "sim bonus" });
  await M("POST", `/master/s/${code}/adjust`, { playerId: bonusTo.playerId, points: 20, note: "🍺 chug" });
  check("chug counted for the master", (await mv()).chugs?.[bonusTo.playerId] === 1);
  await M("POST", `/master/s/${code}/adjust`, { playerId: bonusTo.playerId, points: -20, note: "🍺 chug" });
  check("chug undo", ((await mv()).chugs?.[bonusTo.playerId] ?? 0) === 0);
  const after = (await mv()).leaderboard.find((b) => b.name === bonusTo.name).points;
  check("bonus points to a player", after === before + 3, `${before} → ${after}`);
  await toPhase("leaderboard");
  await act("next");
  const pod = (await me(P[0])).data;
  check("podium + finished [SC-7]", pod.session.phase === "podium" && pod.session.status === "finished" && pod.leaderboard?.length === 7);
  const ranks = pod.leaderboard.map((r) => r.rank);
  check("ranks are sorted, ties share", ranks.every((r, i) => i === 0 || r >= ranks[i - 1]));
  check("join after finish → 410", (await call("POST", `/s/${code}/join`, { body: { name: "Sen" } })).status === 410);
  noLeak("podium has no secrets", { ...pod, leaderboard: [] });

  section("TEST-only tools [T-4, T-7]");
  const t = await M("POST", `/master/s/${code}/bots`, { n: 2 });
  if (env !== "live") {
    const code2 = (await M("POST", "/master/sessions")).data.code;
    cleanup.extraSessions.push(code2);
    const b = await M("POST", `/master/s/${code2}/bots`, { n: 6 });
    check("bots added", b.data?.added?.length === 6, JSON.stringify(b.data));
    await M("POST", `/master/s/${code2}/action`, { action: "start" });
    const vv = (await M("GET", `/master/s/${code2}`)).data;
    check("6 bots → 3 groups", vv.groups.length === 3);
    for (let i = 0; i < 40; i++) {
      const x = (await M("GET", `/master/s/${code2}`)).data;
      if (x.session.phase === "open" && x.question && x.question.type !== "challenge") break;
      await M("POST", `/master/s/${code2}/action`, { action: "next" });
    }
    const ba = await M("POST", `/master/s/${code2}/bots/answer`);
    check("bots answer", ba.data?.answered >= 3, JSON.stringify(ba.data));
    const rs = await M("POST", `/master/s/${code2}/reset`);
    const after2 = (await M("GET", `/master/s/${code2}`)).data;
    check("reset → lobby, players kept", rs.status === 200 && after2.session.phase === "lobby" && after2.players.length === 6);
  } else {
    check("bots are refused on LIVE", t.status === 403);
  }
}

async function doCleanup() {
  for (const id of cleanup.clips ?? []) await M("DELETE", `/master/clips/${id}`);
  section("Cleanup");
  for (const id of cleanup.questions) await M("DELETE", `/master/questions/${id}`);
  const left = await M("GET", "/master/questions");
  check("sim questions deleted", !(left.data?.questions ?? []).some((x) => cleanup.questions.has(x.id)));
  for (const c of [cleanup.flowSession, ...cleanup.extraSessions].filter(Boolean)) await M("DELETE", `/master/sessions/${c}`);
  if (cleanup.session) {
    const del = await M("DELETE", `/master/sessions/${cleanup.session}`);
    const gone = await call("GET", `/s/${cleanup.session}`);
    check("session deleted [NF-8]", del.status === 200 && gone.data?.exists === false);
  }
}

try {
  await main();
  await flow();
} catch (e) {
  check("simulation ran without crashing", false, e.stack ?? String(e));
} finally {
  await doCleanup().catch((e) => check("cleanup", false, String(e)));
  console.log(`\n${fail ? "❌" : "✅"} ${pass} passed, ${fail} failed`);
  if (fail) console.log("Failed:\n - " + failures.join("\n - "));
  process.exit(fail ? 1 : 0);
}
