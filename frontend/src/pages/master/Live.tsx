// Live tab: one giant "next" button + the current question with the answer + answers per group [F-2..F-8, SC-3]
import { useState } from "react";
import type { Question } from "../../../../shared/types";
import { CATEGORY } from "../../copy";
import { useTicker } from "../../usePoll";
import type { MasterAnswer, MasterView } from "../../views";
import type { MasterCtx } from "./Master";

const PHASE_LABEL: Record<string, string> = {
  lobby: "🛋️ Lobby",
  groups: "👥 Grupper vises",
  intro: "📣 Kategori-intro",
  open: "✍️ Åpent for svar",
  locked: "🔒 Låst",
  reveal: "👀 Fasit vist",
  leaderboard: "🏆 Stillingen",
  podium: "🥇 Podium (ferdig)",
};

function nextLabel(d: MasterView): string {
  const s = d.session;
  const lastQ = d.qIndex >= d.roundQuestions.length - 1;
  const lastRound = s.round >= s.rounds - 1;
  switch (s.phase) {
    case "lobby":
      return `▶ Start quizen (${d.players.length} spillere)`;
    case "groups":
      return `Vis kategori: ${CATEGORY[s.category].emoji} ${CATEGORY[s.category].name} →`;
    case "intro":
      return d.roundQuestions.length ? "Åpne første spørsmål →" : "Ingen spørsmål: vis stillingen →";
    case "open":
      return "🔒 Lås svarene";
    case "locked":
      return "👀 Vis fasit";
    case "reveal":
      return lastQ ? "Vis stillingen 🏆" : "Neste spørsmål →";
    case "leaderboard":
      return lastRound ? "Til podiet 🥇" : "Neste runde: nye grupper →";
    default:
      return "Ferdig 🎉";
  }
}

export default function Live({ ctx }: { ctx: MasterCtx }) {
  const { data: d, code } = ctx;
  const s = d.session;
  const [busy, setBusy] = useState(false);
  useTicker(1000);
  const act = async (action: string, extra: Record<string, unknown> = {}) => {
    setBusy(true);
    await ctx.call("POST", `/master/s/${code}/action`, { action, ...extra });
    setBusy(false);
  };
  const confirmAct = (msg: string, action: string) => confirm(msg) && act(action);
  const left = s.endsAt ? Math.max(0, Math.ceil((Date.parse(s.endsAt) - Date.now()) / 1000)) : null;
  const timer = s.timerEndsAt ? Math.max(0, Math.ceil((Date.parse(s.timerEndsAt) - Date.now()) / 1000)) : null;
  const cat = CATEGORY[s.category];
  const answeredGroups = new Set(d.answers.filter((a) => a.value).map((a) => a.groupNo)).size;

  return (
    <section className="space-y-4">
      {/* status line */}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="rounded-full px-3 py-1 font-bold text-night" style={{ background: cat.color }}>
          {cat.emoji} Runde {s.round + 1}/{s.rounds}: {cat.name}
        </span>
        <span className="rounded-full bg-white/10 px-3 py-1 font-bold">{PHASE_LABEL[s.phase]}</span>
        {d.question && (
          <span className="rounded-full bg-white/10 px-3 py-1">
            Spm {d.qIndex + 1}/{d.roundQuestions.length}
          </span>
        )}
        {s.paused && <span className="rounded-full bg-tartan px-3 py-1 font-bold">🍺 PAUSE</span>}
        {s.board && <span className="rounded-full bg-gold px-3 py-1 font-bold text-night">🏆 Stilling vises</span>}
        {left !== null && s.phase === "open" && <span className="rounded-full bg-white/10 px-3 py-1 tabular-nums">⏱ {left}s</span>}
      </div>

      {/* THE button */}
      <button disabled={busy || s.phase === "podium"} onClick={() => act("next")} className="btn btn-primary w-full py-6 text-2xl">
        {busy ? "…" : nextLabel(d)}
      </button>

      {/* secondary controls */}
      <div className="grid grid-cols-3 gap-2 text-base">
        <button disabled={busy || s.phase === "lobby"} onClick={() => act("back")} className="btn btn-ghost text-base">
          ← Tilbake
        </button>
        <button disabled={busy} onClick={() => act(s.paused ? "resume" : "pause")} className="btn btn-ghost text-base">
          {s.paused ? "▶ Fortsett" : "🍺 Pause"}
        </button>
        <button disabled={busy} onClick={() => act("board", { on: !s.board })} className="btn btn-ghost text-base">
          {s.board ? "Skjul stilling" : "🏆 Stilling"}
        </button>
        {s.phase === "open" && (
          <button disabled={busy} onClick={() => act("reveal")} className="btn btn-ghost text-base">
            👀 Fasit nå
          </button>
        )}
        {(s.phase === "open" || s.phase === "locked") && (
          <button disabled={busy} onClick={() => confirmAct("Hoppe over dette spørsmålet?", "skip")} className="btn btn-ghost text-base">
            ⏭ Hopp over
          </button>
        )}
        {s.phase === "groups" && (
          <button disabled={busy} onClick={() => act("regroup")} className="btn btn-ghost text-base">
            🔀 Stokk om
          </button>
        )}
        {s.status !== "finished" && s.status !== "lobby" && (
          <button disabled={busy} onClick={() => confirmAct("Avslutte quizen og vise podiet nå?", "finish")} className="btn btn-ghost text-base">
            🏁 Avslutt
          </button>
        )}
      </div>

      {/* challenge timer [Q-8] */}
      {d.question?.type === "challenge" && (s.phase === "open" || s.phase === "locked") && (
        <div className="card flex flex-wrap items-center gap-2 p-3">
          <span className="font-display text-xl font-black tabular-nums text-gold">⏱ {timer !== null ? `${timer}s` : "–"}</span>
          {[30, 60, 90].map((sec) => (
            <button key={sec} onClick={() => act("timer", { seconds: sec })} className="btn btn-ghost min-h-10 px-3 py-1 text-base">
              {sec}s
            </button>
          ))}
          <button onClick={() => act("timer", { seconds: 0 })} className="btn btn-ghost min-h-10 px-3 py-1 text-base">
            Stopp
          </button>
        </div>
      )}

      {s.phase === "lobby" && <LobbyPlayers d={d} />}
      {s.phase === "groups" && <GroupList d={d} />}
      {d.question && <QuestionCard q={d.question} />}
      {d.question && (s.phase === "open" || s.phase === "locked" || s.phase === "reveal") && (
        <>
          <p className="text-sm text-fur">
            Svart: {answeredGroups}/{d.groups.length} grupper
          </p>
          {d.question.answer?.vote ? <VoteList ctx={ctx} q={d.question} /> : <AnswerList ctx={ctx} q={d.question} />}
        </>
      )}
      {(s.phase === "leaderboard" || s.phase === "podium") && <MiniBoard d={d} />}
    </section>
  );
}

function LobbyPlayers({ d }: { d: MasterView }) {
  return (
    <div className="card p-4">
      <p className="mb-2 text-sm text-fur">Påmeldt ({d.players.length}):</p>
      <div className="flex flex-wrap gap-2">
        {d.players.map((p) => (
          <span key={p.id} className="rounded-full bg-navy-light px-3 py-1">
            {p.isBot ? "🤖 " : ""}
            {p.name}
          </span>
        ))}
      </div>
    </div>
  );
}

function GroupList({ d }: { d: MasterView }) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {d.groups.map((g) => (
        <div key={g.no} className="card p-3">
          <p className="text-sm text-fur">Gruppe {g.no}</p>
          {g.members.map((m) => (
            <p key={m.id} className="font-semibold">
              <span className="mr-2 inline-block w-7 rounded bg-gold text-center text-night">{m.slot}</span>
              {m.name}
            </p>
          ))}
        </div>
      ))}
    </div>
  );
}

/** The question as the master sees it: everything, including parts and the answer [D-7]. */
function QuestionCard({ q }: { q: Question }) {
  const correct = q.answer?.correct;
  return (
    <div className="card space-y-3 p-4">
      <p className="font-display text-2xl font-bold">{q.shared.text}</p>
      {q.partA && q.partB && (
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="rounded-lg bg-white/5 p-3">
            <p className="text-xs font-bold text-gold">MOBIL A {q.partA.showsOptions ? "· har alternativene" : ""}</p>
            <p>{q.partA.text}</p>
          </div>
          <div className="rounded-lg bg-white/5 p-3">
            <p className="text-xs font-bold text-gold">MOBIL B {q.partB.showsOptions ? "· har alternativene" : ""}</p>
            <p>{q.partB.text}</p>
          </div>
        </div>
      )}
      {q.options && (
        <ol className="grid gap-1">
          {q.options.map((o, i) => (
            <li key={i} className={`rounded-lg px-3 py-1 ${i === correct ? "bg-ok font-bold text-night" : "bg-white/5"}`}>
              {String.fromCharCode(65 + i)}. {o} {i === correct && "✓"}
            </li>
          ))}
        </ol>
      )}
      {(q.type === "text" || q.type === "number") && correct !== undefined && correct !== null && correct !== "" && (
        <p className="rounded-lg bg-ok/20 px-3 py-2">
          Fasit: <b>{String(correct)}</b>
          {q.answer?.aliases?.length ? <span className="text-fur"> (også: {q.answer.aliases.join(", ")})</span> : null}
        </p>
      )}
      {q.answer?.note && <p className="text-sm text-fur">📝 {q.answer.note}</p>}
      <p className="text-xs text-snow/40">
        {q.points} p · {q.plays ? `${q.plays} spiller, ` : ""}svarer: {q.answerSlot === "any" ? "A eller B" : q.answerSlot === "each" ? "hver mobil" : q.answerSlot === "solo" ? "alle, hver for seg (ingen lag)" : q.answerSlot}
        {q.timeLimitS ? ` · ${q.timeLimitS}s` : ""}
      </p>
    </div>
  );
}

const show = (v: MasterAnswer["value"]) =>
  !v ? "–" : v.choice !== undefined ? String.fromCharCode(65 + v.choice) : v.number !== undefined ? String(v.number) : v.text !== undefined ? `«${v.text}»` : `${v.artist || "?"} – ${v.title || "?"}`;

/** Per group (per phone for songs): the answer + ✓/½/✗/custom [SC-3]. */
function AnswerList({ ctx, q }: { ctx: MasterCtx; q: Question }) {
  const { data: d, code } = ctx;
  const songish = q.type === "song" || q.type === "songtext";
  const solo = q.answerSlot === "solo";
  const score = (groupNo: number, slot: string, points: number | null) =>
    ctx.call("PUT", `/master/s/${code}/score`, { questionId: q.id, groupNo, slot, points });
  return (
    <div className="space-y-2">
      {d.groups.map((g) =>
        // solo: one row per player (slot = player id); songs "each": per phone; else per group
        (solo ? g.members.map((m) => m.id) : q.type === "song" && !q.plays ? ["A", "B"] : ["*"]).map((slot) => {
          const a = d.answers.find((x) => x.groupNo === g.no && x.slot === slot);
          const who = solo ? `🙋 ${g.members.find((m) => m.id === slot)?.name ?? "?"}` : g.members.map((m) => m.name).join(" + ");
          return (
            <div key={`${g.no}${slot}`} className="card flex flex-wrap items-center gap-2 p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm text-fur">
                  G{g.no}
                  {slot === "A" || slot === "B" ? ` · mobil ${slot}` : ""} · {who}
                </p>
                <p className="font-display text-lg font-bold">{show(a?.value ?? null)}</p>
                {d.votes && <p className="text-sm text-gold">🗳️ {d.votes.find((v) => v.groupNo === g.no)?.votes ?? 0} stemmer</p>}
                {songish && (() => {
                  const song = d.assignments.find((x) => x.questionId === q.id && x.groupNo === g.no && x.slot === (q.plays ? "P" : slot));
                  return (
                    <p className="truncate text-xs text-gold">
                      🎵 {song ? `${song.artist} – ${song.title}` : "⚠️ ingen låt valgt (🎵 Musikk-fanen)"}
                      {q.type === "songtext" && song && <b> → {song.answer ?? "⚠️ ingen fasit"}</b>}
                    </p>
                  );
                })()}
              </div>
              <span className={`min-w-12 rounded-lg px-2 py-1 text-center font-bold tabular-nums ${a?.points ? "bg-ok text-night" : a?.points === 0 ? "bg-tartan" : "bg-white/10"}`}>
                {a?.points ?? "–"}
                {a?.auto === 1 ? "·a" : ""}
              </span>
              <div className="flex gap-1">
                <button className="btn btn-ghost min-h-10 px-3 py-1 text-base" onClick={() => score(g.no, slot, q.points)}>
                  ✓
                </button>
                <button className="btn btn-ghost min-h-10 px-3 py-1 text-base" onClick={() => score(g.no, slot, q.points / 2)}>
                  ½
                </button>
                <button className="btn btn-ghost min-h-10 px-3 py-1 text-base" onClick={() => score(g.no, slot, 0)}>
                  ✗
                </button>
                <button
                  className="btn btn-ghost min-h-10 px-3 py-1 text-base"
                  onClick={() => {
                    const v = prompt("Poeng (f.eks. 2 eller 0.5):", String(a?.points ?? q.points));
                    if (v !== null && v.trim() !== "" && !isNaN(Number(v.replace(",", ".")))) score(g.no, slot, Number(v.replace(",", ".")));
                  }}
                >
                  …
                </button>
              </div>
            </div>
          );
        }),
      )}
      {q.type === "challenge" && <Chugs ctx={ctx} />}
      <p className="text-xs text-snow/40">«·a» = automatisk poeng. Trykk ✓/½/✗ for å overstyre. Overstyring blir stående.</p>
    </div>
  );
}

/** 🍺 per player: +20 to the chugger AND +20 to their whole group (each member) [user's rule, 19 Dec]. */
function Chugs({ ctx }: { ctx: MasterCtx }) {
  const { data: d, code } = ctx;
  const chug = async (playerId: string, groupNo: number, sign: 1 | -1) => {
    await ctx.call("POST", `/master/s/${code}/adjust`, { playerId, points: 20 * sign, note: "🍺 chug" });
    await ctx.call("POST", `/master/s/${code}/adjust`, { groupNo, points: 20 * sign, note: "🍺 chug (lag)" });
  };
  return (
    <div className="card space-y-2 p-3">
      <p className="font-bold">🍺 Chug: +20 til den som chugger og +20 til hele laget</p>
      {d.groups.map((g) => (
        <div key={g.no} className="flex flex-wrap items-center gap-2">
          <span className="w-8 font-bold text-gold">G{g.no}</span>
          {g.members.map((m) => {
            const n = d.chugs?.[m.id] ?? 0;
            return (
              <span key={m.id} className="flex items-center gap-1 rounded-lg bg-white/5 p-1">
                <button className="btn btn-ghost min-h-10 px-3 py-1 text-base" onClick={() => chug(m.id, g.no, 1)}>
                  🍺 {m.name} {n > 0 ? `×${n}` : ""}
                </button>
                {n > 0 && (
                  <button className="px-2 text-sm text-tartan" title="Angre én" onClick={() => confirm(`Angre én chug for ${m.name}?`) && chug(m.id, g.no, -1)}>
                    ↶
                  </button>
                )}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** Vote question: every player's own answer, votes per answer and per team, 🏆 to the winning team. */
function VoteList({ ctx, q }: { ctx: MasterCtx; q: Question }) {
  const { data: d, code } = ctx;
  const name = (slot: string) => d.players.find((p) => p.id === slot)?.name ?? "?";
  const votesFor = (g: number, slot: string) => d.votes?.find((v) => v.key === `${g}:${slot}`)?.votes ?? 0;
  return (
    <div className="space-y-2">
      {d.groups.map((g) => {
        const rows = d.answers.filter((a) => a.groupNo === g.no);
        const total = rows.reduce((s, a) => s + votesFor(g.no, a.slot), 0);
        return (
          <div key={g.no} className="card space-y-1 p-3">
            <div className="flex items-center gap-2">
              <p className="flex-1 font-bold text-gold">
                G{g.no} · {g.members.map((m) => m.name).join(" + ")}
              </p>
              {d.votes && <span className="font-display text-lg font-black">🗳️ {total}</span>}
              <button
                className="btn btn-ghost min-h-10 px-3 py-1 text-base"
                onClick={() => confirm(`Gi ${q.points} poeng til G${g.no} (alle på laget)?`) && ctx.call("POST", `/master/s/${code}/adjust`, { groupNo: g.no, points: q.points, note: "🏆 avstemning" })}
              >
                🏆 +{q.points}
              </button>
            </div>
            {rows.length === 0 && <p className="text-sm text-fur">Ingen svar ennå</p>}
            {rows.map((a) => (
              <p key={a.slot} className="text-sm">
                <b>{name(a.slot)}:</b> {a.value?.text ?? ""} {d.votes ? <span className="text-gold">· {votesFor(g.no, a.slot)} stemmer</span> : null}
              </p>
            ))}
          </div>
        );
      })}
      <p className="text-xs text-snow/40">Alle skriver sitt eget svar. Ved fasit stemmer alle på svar fra andre lag; gi 🏆 til laget med flest stemmer.</p>
    </div>
  );
}

function MiniBoard({ d }: { d: MasterView }) {
  return (
    <ol className="space-y-1">
      {d.leaderboard.map((e) => (
        <li key={e.id} className="flex justify-between rounded-lg bg-navy px-3 py-2">
          <span>
            {e.rank}. {e.isBot ? "🤖 " : ""}
            {e.name}
          </span>
          <b className="tabular-nums">{e.points}</b>
        </li>
      ))}
    </ol>
  );
}
