// Presenter screen #/screen?code=XXXXX: 16:9, read from across the table (design.md §12) [D-6, D-7, D-8]
// Shows only what the public screen view contains: never answers before reveal, never A/B parts.
import { useCallback, useEffect, useState, type FormEvent } from "react";
import hero from "../../../images/main-image.jpeg";
import { IS_LIVE, api, store } from "../api";
import Confetti from "../components/Confetti";
import QR, { joinLink } from "../components/QR";
import Snow from "../components/Snow";
import { CATEGORY, t } from "../copy";
import { usePoll, useTicker } from "../usePoll";
import type { BoardEntry, QuestionView, SessionSummary } from "../views";

type ScreenData = {
  session: SessionSummary;
  players?: string[];
  groups?: string[][];
  leaderboard?: BoardEntry[];
  question?: QuestionView;
  answered?: { groups: number; of: number };
  songs?: { title: string; artist: string; coverUrl?: string; answer?: string | null }[];
  votes?: { groupNo: number; key: string; text: string; votes: number }[];
};

const codeFromHash = () => new URLSearchParams(location.hash.split("?")[1] ?? "").get("code")?.toUpperCase() ?? null;

export default function Screen() {
  const [code, setCode] = useState<string | null>(() => {
    const c = codeFromHash() ?? store.get<string>("screenCode");
    if (c) store.set("screenCode", c);
    return c;
  });
  if (!code) return <AskCode onCode={(c) => (store.set("screenCode", c), setCode(c))} />;
  return <ScreenInner code={code} />;
}

function AskCode({ onCode }: { onCode: (c: string) => void }) {
  const [v, setV] = useState("");
  const submit = (e: FormEvent) => (e.preventDefault(), v.length === 5 && onCode(v.toUpperCase()));
  return (
    <form onSubmit={submit} className="flex min-h-dvh flex-col items-center justify-center gap-4">
      <h1 className="text-5xl font-black">🖥️ Storskjerm</h1>
      <input value={v} onChange={(e) => setV(e.target.value.toUpperCase().slice(0, 5))} placeholder="KODE" className="rounded-xl bg-navy px-6 py-4 text-center font-display text-5xl font-black tracking-[0.3em] text-gold" />
      <button className="btn btn-primary">Vis</button>
    </form>
  );
}

const fs = (px: number) => `clamp(${px * 0.45}px, ${(px / 1920) * 100}vw, ${px * 1.4}px)`; // scale with the screen

function ScreenInner({ code }: { code: string }) {
  const fetcher = useCallback((signal: AbortSignal) => api<ScreenData>("GET", `/s/${code}/screen`, { signal }), [code]);
  const { data, serverNow, error } = usePoll(fetcher);
  useTicker(500);
  if (error?.code === "unknown_code") return <p className="p-20 text-center text-4xl">Fant ikke quiz {code} 🤔</p>;
  if (!data) return <p className="p-20 text-center text-4xl">❄️</p>;
  const s = data.session;
  const cat = CATEGORY[s.category];
  const showBoard = (s.phase === "leaderboard" || s.board) && data.leaderboard;
  const secs = (iso: string | null) => (iso ? Math.max(0, Math.ceil((Date.parse(iso) - serverNow()) / 1000)) : null);

  return (
    <div
      className="relative w-full overflow-hidden bg-night"
      style={{ ["--cat" as string]: cat.color, marginTop: IS_LIVE ? 0 : 28, height: IS_LIVE ? "100dvh" : "calc(100dvh - 28px)" }}
    >
      <FullscreenButton />
      {s.phase === "lobby" && <Lobby code={code} players={data.players ?? []} />}
      {s.phase !== "lobby" && s.phase !== "podium" && !showBoard && (
        <>
          <TopBar s={s} q={data.question} />
          <div className="absolute inset-x-0 bottom-0 top-[12vh] flex flex-col items-center justify-center px-[5vw]">
            {s.phase === "groups" && <Groups groups={data.groups ?? []} />}
            {s.phase === "intro" && <Intro s={s} />}
            {(s.phase === "open" || s.phase === "locked" || s.phase === "reveal") && data.question && (
              <QuestionStage q={data.question} s={s} answered={data.answered} songs={data.songs} votes={data.votes} left={secs(s.endsAt)} timer={secs(s.timerEndsAt)} />
            )}
          </div>
        </>
      )}
      {showBoard && <Board list={data.leaderboard!} />}
      {s.phase === "podium" && data.leaderboard && <Podium list={data.leaderboard} />}
      {s.paused && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-night/95">
          <div className="pop" style={{ fontSize: fs(260) }}>
            🍺
          </div>
          <h2 className="font-black" style={{ fontSize: fs(120) }}>
            {t.paused}
          </h2>
        </div>
      )}
    </div>
  );
}

function FullscreenButton() {
  return (
    <button
      onClick={() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())}
      className="absolute right-3 bottom-3 z-40 rounded-lg bg-white/5 px-3 py-1 text-sm text-snow/40 hover:text-snow"
    >
      ⛶ fullskjerm
    </button>
  );
}

function TopBar({ s, q }: { s: SessionSummary; q?: QuestionView }) {
  const cat = CATEGORY[s.category];
  return (
    <div className="absolute inset-x-0 top-0 z-10">
      <div className="flex h-[10vh] items-center justify-between px-[3vw]">
        <span className="font-display font-black" style={{ fontSize: fs(56), color: cat.color }}>
          {cat.emoji} {cat.name}
        </span>
        <span className="font-display font-bold text-fur" style={{ fontSize: fs(40) }}>
          Runde {s.round + 1}/{s.rounds}
          {q ? ` · Spørsmål ${q.number}/${q.count}` : ""}
        </span>
      </div>
      <div className="tartan h-[1.2vh]" />
    </div>
  );
}

function Lobby({ code, players }: { code: string; players: string[] }) {
  const short = joinLink(code).replace(/^https?:\/\//, "").replace(/\?.*$/, "");
  return (
    <div className="absolute inset-0">
      <img src={hero} alt="" className="absolute inset-0 h-full w-full scale-105 object-cover object-[50%_30%] opacity-35 blur-sm" />
      <div className="absolute inset-0 bg-gradient-to-t from-night via-night/60 to-night/30" />
      <Snow count={70} />
      <div className="relative flex h-full items-center justify-center gap-[5vw] px-[5vw]">
        <div className="flex-1">
          <h1 className="font-black leading-none drop-shadow-xl" style={{ fontSize: fs(130) }}>
            {t.title} 🎄
          </h1>
          <p className="mt-[3vh] text-fur" style={{ fontSize: fs(42) }}>
            Bli med på <b className="text-snow">{short}</b>
          </p>
          <p className="font-display font-black tracking-[0.25em] text-gold drop-shadow-xl" style={{ fontSize: fs(220) }}>
            {code}
          </p>
          <div className="mt-[2vh] flex flex-wrap gap-[1vw]">
            {players.map((n) => (
              <span key={n} className="pop rounded-full bg-navy px-[1.4vw] py-[0.6vh] font-display font-bold" style={{ fontSize: fs(40) }}>
                {n}
              </span>
            ))}
          </div>
        </div>
        <div className="flex flex-col items-center gap-[1vh]">
          <div className="rounded-3xl bg-snow p-[1vw]">
            <QR code={code} size={Math.min(innerWidth * 0.24, innerHeight * 0.5)} />
          </div>
          <p className="text-fur" style={{ fontSize: fs(32) }}>
            Skann med mobilen 📱
          </p>
        </div>
      </div>
    </div>
  );
}

function Groups({ groups }: { groups: string[][] }) {
  return (
    <div className="w-full">
      <h2 className="mb-[4vh] text-center font-black" style={{ fontSize: fs(90) }}>
        {t.findGroup}
      </h2>
      <div className="grid gap-[2vw]" style={{ gridTemplateColumns: `repeat(${Math.min(4, Math.max(2, groups.length))}, minmax(0, 1fr))` }}>
        {groups.map((g, i) => (
          <div key={i} className="card pop p-[2vw] text-center" style={{ animationDelay: `${i * 0.12}s` }}>
            <p className="text-fur" style={{ fontSize: fs(30) }}>
              Gruppe {i + 1}
            </p>
            {g.map((n, j) => (
              <p key={n} className="font-display font-black" style={{ fontSize: fs(56) }}>
                <span className="mr-3 text-gold">{"ABC"[j]}</span>
                {n}
              </p>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function Intro({ s }: { s: SessionSummary }) {
  const cat = CATEGORY[s.category];
  return (
    <div className="text-center">
      <div className="pop" style={{ fontSize: fs(300) }}>
        {cat.emoji}
      </div>
      <h1 className="font-black" style={{ fontSize: fs(180), color: cat.color }}>
        {cat.name}
      </h1>
      <p className="mx-auto mt-[2vh] max-w-[70vw]" style={{ fontSize: fs(50) }}>
        {cat.rule}
      </p>
    </div>
  );
}

function Ring({ seconds, total }: { seconds: number; total: number }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  const frac = total ? seconds / total : 0;
  return (
    <div className="relative" style={{ width: fs(200), height: fs(200) }}>
      <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
        <circle cx="50" cy="50" r={r} fill="none" stroke="rgb(255 255 255 / .1)" strokeWidth="7" />
        <circle cx="50" cy="50" r={r} fill="none" stroke={seconds <= 10 ? "#B3202A" : "var(--cat)"} strokeWidth="7" strokeDasharray={c} strokeDashoffset={c * (1 - frac)} strokeLinecap="round" style={{ transition: "stroke-dashoffset .5s linear" }} />
      </svg>
      <span className="absolute inset-0 flex items-center justify-center font-display font-black tabular-nums" style={{ fontSize: fs(64) }}>
        {seconds}
      </span>
    </div>
  );
}

function QuestionStage({
  q,
  s,
  answered,
  songs,
  votes,
  left,
  timer,
}: {
  q: QuestionView;
  s: SessionSummary;
  answered?: { groups: number; of: number };
  songs?: ScreenData["songs"];
  votes?: ScreenData["votes"];
  left: number | null;
  timer: number | null;
}) {
  const reveal = s.phase === "reveal";
  return (
    <div className="flex w-full flex-col items-center gap-[3vh]">
      <div className="flex w-full items-center gap-[3vw]">
        <div className="flex-1">
          {q.shared.image && <img src={q.shared.image} alt="" className="mb-[2vh] max-h-[35vh] rounded-2xl" />}
          <h1 className="font-black leading-tight" style={{ fontSize: fs((reveal && q.revealText) || (q.shared.text?.length ?? 0) > 90 ? 64 : 84) }}>
            {(reveal && q.revealText) || q.shared.text}
          </h1>
          {q.split && !reveal && (
            <p className="mt-[2vh] text-fur" style={{ fontSize: fs(38) }}>
              🤫 A og B har hver sin del på mobilen. Snakk sammen!
            </p>
          )}
          {(q.type === "song" || q.type === "songtext") && !reveal && (
            <p className="mt-[2vh] text-fur" style={{ fontSize: fs(38) }}>
              {q.plays ? `🎧 Mobil ${q.plays} spiller en hemmelig låt. Mobil ${q.plays === "A" ? "B" : "A"} svarer!` : "🎧 Hver mobil spiller sin egen hemmelige låt"}
            </p>
          )}
        </div>
        {left !== null && s.phase === "open" && q.timeLimitS && <Ring seconds={left} total={q.timeLimitS} />}
        {q.type === "challenge" && timer !== null && <Ring seconds={timer} total={Math.max(timer, 60)} />}
      </div>

      {q.options && (
        <div className="grid w-full grid-cols-2 gap-[1.5vw]">
          {q.options.map((o, i) => {
            const right = reveal && i === q.correct;
            return (
              <div
                key={i}
                className={`flex items-center gap-[1.5vw] rounded-2xl px-[2vw] py-[2vh] font-display font-bold transition ${right ? "pop bg-ok text-night" : reveal ? "bg-white/5 opacity-40" : "bg-navy"}`}
                style={{ fontSize: fs(50) }}
              >
                <span className="opacity-50">{String.fromCharCode(65 + i)}</span> {o} {right && "✓"}
              </div>
            );
          })}
        </div>
      )}

      {reveal && (q.type === "text" || q.type === "number") && q.correct !== null && q.correct !== undefined && (
        <div className="pop rounded-3xl bg-ok px-[4vw] py-[2vh] text-center text-night">
          <p className="font-bold uppercase tracking-widest" style={{ fontSize: fs(30) }}>
            Riktig svar
          </p>
          <p className="font-display font-black" style={{ fontSize: fs(110) }}>
            {String(q.correct)}
          </p>
        </div>
      )}
      {reveal && votes && (
        <div className="w-full space-y-[1.2vh]">
          <p className="text-center font-bold text-gold" style={{ fontSize: fs(40) }}>
            🗳️ Stem på mobilen! (ikke på eget lag) · Laget med flest stemmer vinner
          </p>
          <div className="flex flex-wrap justify-center gap-[1vw]">
            {[...new Set(votes.map((v) => v.groupNo))]
              .map((g) => ({ g, n: votes.filter((v) => v.groupNo === g).reduce((s, v) => s + v.votes, 0) }))
              .sort((a, b) => b.n - a.n)
              .map(({ g, n }, i) => (
                <span key={g} className={`rounded-full px-[1.5vw] py-[0.5vh] font-display font-black ${i === 0 && n > 0 ? "bg-gold text-night" : "bg-white/10"}`} style={{ fontSize: fs(36) }}>
                  Lag {g}: {n}
                </span>
              ))}
          </div>
          {[...votes].sort((a, b) => b.votes - a.votes).map((v, i) => (
            <div key={v.key} className="pop card flex items-center gap-[2vw] px-[2vw] py-[1.5vh]" style={{ animationDelay: `${i * 0.1}s` }}>
              <p className="flex-1 font-display font-bold" style={{ fontSize: fs(42) }}>
                {v.text}
              </p>
              <p className="font-display font-black tabular-nums text-gold" style={{ fontSize: fs(60) }}>
                {v.votes}
              </p>
            </div>
          ))}
        </div>
      )}
      {reveal && songs && songs.length > 0 && (
        <div className="flex flex-wrap justify-center gap-[2vw]">
          {songs.map((sg, i) => (
            <div key={i} className="pop card flex items-center gap-[1vw] p-[1vw]" style={{ animationDelay: `${i * 0.15}s` }}>
              {sg.coverUrl && <img src={sg.coverUrl} alt="" className="rounded-lg" style={{ width: fs(120), height: fs(120) }} />}
              <div>
                <p className="font-display font-black" style={{ fontSize: fs(40) }}>
                  {sg.title}
                </p>
                <p className="text-fur" style={{ fontSize: fs(30) }}>
                  {sg.artist}
                </p>
                {sg.answer && (
                  <p className="font-bold text-gold" style={{ fontSize: fs(34) }}>
                    → {sg.answer}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {reveal && q.note && (
        <p className="text-fur" style={{ fontSize: fs(36) }}>
          {q.note}
        </p>
      )}

      <div className="mt-[1vh] font-display font-bold" style={{ fontSize: fs(44) }}>
        {s.phase === "open" && answered && answered.of > 0 && q.type !== "challenge" && (
          <span>
            ✓ {answered.groups}/{answered.of} grupper har svart
          </span>
        )}
        {s.phase === "locked" && <span>🔒 Svarene er låst</span>}
      </div>
    </div>
  );
}

function Board({ list }: { list: BoardEntry[] }) {
  const top = list.slice(0, 10);
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center px-[10vw]">
      <h1 className="mb-[3vh] font-black" style={{ fontSize: fs(100) }}>
        {t.leaderboard}
      </h1>
      <ol className="w-full space-y-[1vh]">
        {top.map((e, i) => (
          <li
            key={e.name}
            className="rise flex items-center justify-between rounded-2xl px-[2vw] py-[1vh] font-display font-bold"
            style={{ fontSize: fs(48), animationDelay: `${i * 0.08}s`, background: i === 0 ? "var(--color-gold)" : "var(--color-navy)", color: i === 0 ? "var(--color-night)" : undefined }}
          >
            <span>
              <span className="mr-[2vw] inline-block w-[3vw] text-right opacity-60">{e.rank}.</span>
              {e.name}
            </span>
            <span className="tabular-nums">{e.points}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

function Podium({ list }: { list: BoardEntry[] }) {
  const top = list.slice(0, 3);
  const medal = ["🥇", "🥈", "🥉"];
  // 3rd place, then 2nd, then a drumroll, then the winner [user's request, 19 Dec]
  const [step, setStep] = useState(0);
  useEffect(() => {
    const ts = [2000, 6000, 10000, 14000].map((ms, i) => setTimeout(() => setStep(i + 1), ms));
    return () => ts.forEach(clearTimeout);
  }, []);
  const shown = (i: number) => (i === 2 ? step >= 1 : i === 1 ? step >= 2 : step >= 4);
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-end pb-[6vh]">
      {step >= 4 && <Confetti count={220} />}
      <Snow count={60} />
      {step === 3 && (
        <p className="pulse absolute top-[30vh] font-display font-black text-gold" style={{ fontSize: fs(110) }}>
          🥁 Og vinneren er…
        </p>
      )}
      <h1 className="absolute top-[6vh] font-black" style={{ fontSize: fs(120) }}>
        {t.podium}
      </h1>
      <div className="flex w-[70vw] items-end justify-center gap-[2vw]">
        {[1, 0, 2].map((i) =>
          top[i] ? (
            <div key={i} className={`flex flex-1 flex-col items-center ${shown(i) ? "pop" : "invisible"}`}>
              <div style={{ fontSize: fs(120) }}>{medal[top[i].rank - 1] ?? "🎖️"}</div>
              <div className="font-display font-black" style={{ fontSize: fs(64) }}>
                {top[i].name}
              </div>
              <div className="tartan flex w-full items-start justify-center rounded-t-3xl pt-[2vh] font-display font-black" style={{ height: ["48vh", "36vh", "28vh"][i], fontSize: fs(70) }}>
                {top[i].points}
              </div>
            </div>
          ) : null,
        )}
      </div>
    </div>
  );
}
