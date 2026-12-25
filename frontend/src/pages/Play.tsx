// The player's phone #/play (design.md §6) [F-1, F-6, F-7, F-9, GR-5, SP-*, SC-5, Q-*]
import { useCallback, useEffect, useRef, useState } from "react";
import { API_ENV, IS_LIVE, api } from "../api";
import ClipPlayer from "../components/ClipPlayer";
import Confetti from "../components/Confetti";
import { CATEGORY, CHEERS, ROASTS, SLOT_C_TRACK, pick, t } from "../copy";
import { clearIdentity, getIdentity, setIdentity, type Identity } from "../identity";
import { store } from "../api";
import { usePoll, useTicker } from "../usePoll";
import type { AnswerValue, BoardEntry, PlayerView, QuestionView } from "../views";

export default function Play() {
  const [id] = useState<Identity | null>(getIdentity);
  useEffect(() => {
    if (!id) location.hash = "#/";
  }, [id]);
  if (!id) return null;
  return <PlayInner id={id} />;
}

function PlayInner({ id }: { id: Identity }) {
  const fetcher = useCallback(
    (signal: AbortSignal, since: string) => api<PlayerView>("GET", `/s/${id.code}/me` + (since ? `?${since}` : ""), { token: id.token, signal }),
    [id],
  );
  const logout = useCallback(() => {
    clearIdentity();
    location.hash = "#/";
  }, []);
  const { data, offline, refresh, serverNow } = usePoll(fetcher, { onAuthError: logout });
  useEffect(() => setIdentity(id), [id]); // keep it fresh

  if (!data) return <Center>❄️ Kobler til…</Center>;
  const s = data.session;
  const cat = CATEGORY[s.category];
  const showBoard = s.phase === "leaderboard" || s.phase === "podium" || s.board;

  return (
    <div className="min-h-dvh pb-10" style={{ ["--cat" as string]: cat.color }}>
      <Header data={data} />
      {offline && <div className="bg-tartan-deep py-1 text-center text-sm">📶 Mistet nettet, prøver igjen…</div>}
      <main className="mx-auto max-w-md px-4 pt-4">
        {s.phase === "lobby" && <Lobby data={data} />}
        {s.phase === "groups" && <Groups data={data} />}
        {s.phase === "intro" && <Intro data={data} />}
        {(s.phase === "open" || s.phase === "locked") && data.question && (
          <Question key={data.question.id} data={data} id={id} serverNow={serverNow} onSaved={refresh} />
        )}
        {s.phase === "reveal" && data.question && <Reveal key={data.question.id} data={data} id={id} onVoted={refresh} />}
        {showBoard && data.leaderboard && <Board list={data.leaderboard} podium={s.phase === "podium"} />}
        {s.phase === "podium" && <p className="mt-6 text-center font-display text-2xl font-bold">{t.thanks}</p>}
      </main>
      {s.paused && (
        <div className="fixed inset-0 z-30 flex flex-col items-center justify-center bg-night/95 text-center">
          <div className="pop text-8xl">🍺</div>
          <h2 className="mt-4 text-4xl font-black">{t.paused}</h2>
          <p className="mt-2 text-fur">{t.pausedSub}</p>
        </div>
      )}
      <button
        className="mx-auto mt-10 block text-sm text-snow/30 underline"
        onClick={() => confirm(t.rejoinConfirm) && logout()}
      >
        {t.rejoin} ({id.name}{API_ENV !== "live" ? ` · ${API_ENV}` : ""})
      </button>
    </div>
  );
}

const Center = ({ children }: { children: React.ReactNode }) => (
  <div className="flex min-h-dvh items-center justify-center p-6 text-center font-display text-2xl">{children}</div>
);

// ---------------------------------------------------------------- header [Q-1, SC-5]
function Header({ data }: { data: PlayerView }) {
  const s = data.session;
  const cat = CATEGORY[s.category];
  const inQuiz = s.status !== "lobby";
  return (
    <header className="sticky z-20 bg-navy/95 backdrop-blur" style={{ top: IS_LIVE ? 0 : 28 }}>
      <div className="mx-auto flex max-w-md items-center justify-between gap-2 px-4 py-2">
        {inQuiz ? (
          <span className="rounded-full px-3 py-1 font-display text-sm font-bold text-night" style={{ background: cat.color }}>
            {cat.emoji} {cat.name}
            {data.question ? ` · ${t.question(data.question.number, data.question.count)}` : ""}
          </span>
        ) : (
          <span className="font-display font-bold">🎄 {t.title}</span>
        )}
        <span className="font-display font-bold tabular-nums">
          ⭐ {data.me.points}
          {data.me.rank ? <span className="text-fur"> · #{data.me.rank}</span> : null}
        </span>
      </div>
      {data.group && inQuiz && (
        <div className="mx-auto max-w-md px-4 pb-2 text-sm text-fur">
          {data.group.mates.length ? <>Du + {data.group.mates.map((m) => `${m.name} (${m.slot})`).join(" + ")} · </> : null}
          <b className="text-snow">{t.youAre(data.group.slot === "AB" ? "solo" : data.group.slot)}</b>
        </div>
      )}
      <div className="tartan h-1.5" />
    </header>
  );
}

// ---------------------------------------------------------------- lobby, groups, intro
function Lobby({ data }: { data: PlayerView }) {
  return (
    <section className="rise text-center">
      <h1 className="mt-6 text-4xl font-black">{t.lobbyTitle}</h1>
      <p className="mt-2 text-fur">{t.lobbyWait}</p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        {data.players?.map((n) => (
          <span key={n} className={`pop rounded-full px-3 py-1 font-semibold ${n === data.me.name ? "bg-gold text-night" : "bg-navy-light"}`}>
            {n}
          </span>
        ))}
      </div>
    </section>
  );
}

function SlotBadge({ slot }: { slot: string }) {
  return (
    <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl font-display text-3xl font-black text-night" style={{ background: "var(--cat)" }}>
      {slot === "AB" ? "★" : slot}
    </span>
  );
}

function Groups({ data }: { data: PlayerView }) {
  if (!data.group) return <p className="mt-10 text-center text-xl">{t.noGroup}</p>;
  return (
    <section className="rise mt-6 text-center">
      <h1 className="text-3xl font-black">{t.findGroup}</h1>
      <div className="card mt-6 space-y-3 p-6">
        {data.group.mates.length ? (
          data.group.mates.map((m) => (
            <div key={m.name} className="pop flex items-center justify-center gap-3 font-display text-4xl font-black">
              {m.name}
            </div>
          ))
        ) : (
          <p className="text-xl">Du spiller solo denne runden ⭐</p>
        )}
      </div>
      <div className="mt-6 flex items-center justify-center gap-3 text-xl">
        <SlotBadge slot={data.group.slot} /> {t.youAre(data.group.slot === "AB" ? "solo" : data.group.slot)}
      </div>
      {data.group.slot === "C" && <p className="mt-3 text-fur">Du er tredjemann: DJ og heiagjeng 🎧📣</p>}
    </section>
  );
}

function Intro({ data }: { data: PlayerView }) {
  const cat = CATEGORY[data.session.category];
  return (
    <section className="mt-10 text-center">
      <div className="pop text-9xl">{cat.emoji}</div>
      <p className="mt-4 text-sm font-bold uppercase tracking-widest text-fur">
        Runde {data.session.round + 1} av {data.session.rounds}
      </p>
      <h1 className="text-5xl font-black" style={{ color: cat.color }}>
        {cat.name}
      </h1>
      <p className="mx-auto mt-4 max-w-xs text-lg">{cat.rule}</p>
    </section>
  );
}

// ---------------------------------------------------------------- the question [SP-1..SP-5, Q-3..Q-10]
type SaveState = "idle" | "saving" | "saved" | "queued";

function useCountdown(iso: string | null, serverNow: () => number) {
  useTicker(500);
  if (!iso) return null;
  return Math.max(0, Math.ceil((Date.parse(iso) - serverNow()) / 1000));
}
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

function Question({ data, id, serverNow, onSaved }: { data: PlayerView; id: Identity; serverNow: () => number; onSaved: () => void }) {
  const q = data.question!;
  const s = data.session;
  const open = s.phase === "open" && !s.paused;
  const slot = data.group?.slot;
  const left = useCountdown(s.endsAt, serverNow);
  const timer = useCountdown(s.timerEndsAt, serverNow);
  const hasSaved = !!data.answer?.value;

  return (
    <section className="rise space-y-4">
      {left !== null && open && (
        <div className={`text-center font-display text-2xl font-black tabular-nums ${left <= 10 ? "text-tartan" : "text-gold"}`}>⏱ {mmss(left)}</div>
      )}

      <div className="card p-5">
        {q.shared.image && <img src={q.shared.image} alt="" className="mb-3 w-full rounded-xl" />}
        <p className="font-display text-2xl font-bold leading-snug">{q.shared.text}</p>
        {q.answerSlot === "solo" && <p className="mt-2 font-bold text-gold">🙋 Alene! Ingen lag – svar selv, ikke jukse 😉</p>}
      </div>

      {q.part && (
        <div className="card border-2 p-5" style={{ borderColor: "var(--cat)" }}>
          <p className="mb-1 text-xs font-bold uppercase tracking-widest" style={{ color: "var(--cat)" }}>
            Bare du ser dette 👀
          </p>
          {q.part.image && <img src={q.part.image} alt="" className="mb-3 w-full rounded-xl" />}
          {q.part.text && <p className="whitespace-pre-line text-xl font-semibold">{q.part.text}</p>}
        </div>
      )}

      {(q.type === "song" || q.type === "songtext") && slot && slot !== "C" && (
        <SongBox q={q} data={data} id={id} slot={slot} />
      )}

      {q.type === "challenge" ? (
        <div className="card p-5 text-center">
          <h2 className="text-3xl font-black">{t.challengeTitle}</h2>
          <p className="mt-2 text-fur">{t.challengeJudge}</p>
          {timer !== null && timer > 0 && <div className="pop mt-4 font-display text-7xl font-black tabular-nums text-gold">{mmss(timer)}</div>}
          {timer === 0 && <div className="mt-4 font-display text-3xl font-black text-tartan">Tiden er ute! ⏰</div>}
        </div>
      ) : q.canAnswer ? (
        <AnswerInput q={q} data={data} id={id} open={open} onSaved={onSaved} />
      ) : (
        <>
          {q.options && <Options options={q.options} disabled />}
          {slot !== "C" && slot && !q.plays && <p className="text-center text-lg text-fur">{t.partnerAnswers}</p>}
          {hasSaved && <p className="text-center font-bold text-ok">{t.saved}</p>}
        </>
      )}

      {slot === "C" && !q.canAnswer && (q.type === "song" || q.type === "songtext" ? <p className="text-center text-xl">{t.slotCQuiet}</p> : !(timer && timer > 0) && <SlotCSong />)}

      {s.phase === "locked" && <p className="text-center font-display text-xl font-bold">{t.locked}</p>}
    </section>
  );
}

function Options({ options, selected, disabled, onPick }: { options: string[]; selected?: number; disabled?: boolean; onPick?: (i: number) => void }) {
  return (
    <div className="grid gap-2">
      {options.map((o, i) => (
        <button
          key={i}
          disabled={disabled}
          onClick={() => onPick?.(i)}
          className={`btn w-full justify-start text-left ${selected === i ? "btn-gold" : "btn-ghost"} disabled:opacity-90`}
        >
          <span className="opacity-60">{String.fromCharCode(65 + i)}</span> {o}
        </button>
      ))}
    </div>
  );
}

/** Autosave ~700 ms after typing, instantly on a tap; queued locally if offline [NF-3]. */
function AnswerInput({ q, data, id, open, onSaved }: { q: QuestionView; data: PlayerView; id: Identity; open: boolean; onSaved: () => void }) {
  const serverValue = data.answer?.value ?? null;
  const [value, setValue] = useState<AnswerValue>(() => store.get<{ q: string; v: AnswerValue }>("pending")?.q === q.id ? store.get<{ q: string; v: AnswerValue }>("pending")!.v : serverValue ?? {});
  const [state, setState] = useState<SaveState>(serverValue ? "saved" : "idle");
  const typing = useRef(false);
  const debounce = useRef<number | undefined>(undefined);

  // Another phone in the group answered: show it, unless I'm typing
  useEffect(() => {
    if (serverValue && !typing.current && state !== "saving") {
      setValue(serverValue);
      setState("saved");
    }
  }, [JSON.stringify(serverValue)]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = useCallback(
    async (v: AnswerValue) => {
      setState("saving");
      store.set("pending", { q: q.id, v });
      try {
        await api("PUT", `/s/${id.code}/answer`, { token: id.token, body: { questionId: q.id, value: v } });
        store.remove("pending");
        setState("saved");
        typing.current = false;
        onSaved();
      } catch (e) {
        const code = (e as { code?: string }).code;
        if (code === "answers_closed" || code === "not_current_question") {
          store.remove("pending");
          setState("idle");
        } else setState("queued");
      }
    },
    [id, q.id, onSaved],
  );

  // retry a queued answer when the network returns
  useEffect(() => {
    if (state !== "queued" || !open) return;
    const r = setTimeout(() => save(value), 3000);
    return () => clearTimeout(r);
  }, [state, open, value, save]);

  const change = (v: AnswerValue, instant = false) => {
    setValue(v);
    typing.current = true;
    clearTimeout(debounce.current);
    if (instant) save(v);
    else debounce.current = window.setTimeout(() => save(v), 700);
  };

  const input =
    "w-full rounded-xl bg-night/80 px-4 py-3 text-xl font-semibold placeholder:text-snow/25 focus:outline-none focus:ring-2 focus:ring-gold disabled:opacity-60";

  return (
    <div className="space-y-3">
      {q.type === "choice" && q.options && <Options options={q.options} selected={value.choice} disabled={!open} onPick={(i) => change({ choice: i }, true)} />}
      {q.type === "text" && <input className={input} disabled={!open} placeholder={t.typeHere} value={value.text ?? ""} onChange={(e) => change({ text: e.target.value })} />}
      {q.type === "number" && (
        <input className={`${input} text-center font-display text-3xl`} disabled={!open} inputMode="decimal" placeholder={t.numberHere} value={value.number ?? ""} onChange={(e) => change({ number: e.target.value as unknown as number })} />
      )}
      {q.type === "songtext" && <input className={input} disabled={!open} placeholder={t.typeHere} value={value.text ?? ""} onChange={(e) => change({ text: e.target.value })} />}
      {q.type === "song" && (
        <>
          <input className={input} disabled={!open} placeholder={t.artist} value={value.artist ?? ""} onChange={(e) => change({ ...value, artist: e.target.value })} />
          <input className={input} disabled={!open} placeholder={t.songTitle} value={value.title ?? ""} onChange={(e) => change({ ...value, title: e.target.value })} />
        </>
      )}
      <p className={`text-center font-bold ${state === "saved" ? "text-ok" : "text-fur"}`}>
        {state === "saved" ? t.saved : state === "saving" ? t.saving : state === "queued" ? t.savedOffline : " "}
      </p>
    </div>
  );
}

// ---------------------------------------------------------------- voting on the other groups' answers
function Vote({ data, id, onVoted }: { data: PlayerView; id: Identity; onVoted: () => void }) {
  const v = data.vote!;
  const [mine, setMine] = useState<string | null>(v.mine);
  const cast = async (key: string) => {
    setMine(key);
    try {
      await api("PUT", `/s/${id.code}/vote`, { token: id.token, body: { questionId: data.question!.id, key } });
      onVoted();
    } catch {
      setMine(v.mine);
    }
  };
  return (
    <section className="rise space-y-4">
      <div className="card p-5">
        <p className="font-display text-xl font-bold">{data.question!.shared.text}</p>
        <p className="mt-2 text-lg text-gold">🗳️ Stem på det beste svaret fra et annet lag! Laget med flest stemmer vinner.</p>
      </div>
      {v.options.length === 0 && <p className="text-center text-fur">Ingen andre svar å stemme på…</p>}
      <div className="grid gap-2">
        {v.options.map((o) => (
          <button
            key={o.key}
            onClick={() => cast(o.key)}
            className={`rounded-xl px-4 py-3 text-left text-lg font-semibold transition ${mine === o.key ? "bg-gold text-night" : "bg-white/5"}`}
          >
            {mine === o.key ? "✓ " : ""}
            {o.text}
          </button>
        ))}
      </div>
      {mine !== null && <p className="text-center font-bold text-ok">Stemme registrert! Du kan bytte til avstemningen stenges.</p>}
    </section>
  );
}

// ---------------------------------------------------------------- song questions [Q-4]
/** The player (with the hidden clip), or a note saying who plays it. */
function SongBox({ q, data, id, slot }: { q: QuestionView; data: PlayerView; id: Identity; slot: string }) {
  if (data.clip?.available && data.clip.key) {
    return (
      <>
        <ClipPlayer code={id.code} token={id.token} clipKey={data.clip.key} startS={data.clip.startS} lengthS={data.clip.lengthS} />
        {q.plays && slot !== "AB" && <p className="text-center text-lg text-fur">🎧 Spill låta for makkeren din. {q.plays === "A" ? "B" : "A"} svarer!</p>}
      </>
    );
  }
  if (q.plays && !data.clip?.plays)
    return <div className="card p-5 text-center text-xl font-semibold">🎧 Mobil {q.plays} spiller låta. Hør godt etter og svar!</div>;
  return <div className="card p-6 text-center text-fur">⏳ Quizmasteren har ikke valgt en låt til dere ennå…</div>;
}

// ---------------------------------------------------------------- slot C [GR-8, GR-9]
function SlotCSong() {
  return (
    <div className="card p-4 text-center">
      <h3 className="text-2xl font-black">{t.slotCTitle}</h3>
      <p className="mb-3 text-sm text-fur">{t.slotCSub}</p>
      <iframe
        title="Slot C-låt"
        src={`https://open.spotify.com/embed/track/${SLOT_C_TRACK}?utm_source=generator&theme=0`}
        width="100%"
        height="152"
        loading="lazy"
        allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
        className="rounded-xl"
      />
    </div>
  );
}

// ---------------------------------------------------------------- reveal [F-6]
function Reveal({ data, id, onVoted }: { data: PlayerView; id: Identity; onVoted: () => void }) {
  const q = data.question!;
  const pts = data.groupPoints ?? 0;
  const answered = !!data.answer?.value;
  const scored = data.answer?.points !== null && data.answer?.points !== undefined;
  const [cheer] = useState(() => pick(CHEERS));
  const [roast] = useState(() => pick(ROASTS));
  const full = pts >= q.points;

  let verdict: React.ReactNode;
  if (q.type === "challenge") verdict = pts > 0 ? <b className="text-ok">{t.youGot(pts)}</b> : <span className="text-fur">{t.notScored}</span>;
  else if (!answered && !pts) verdict = <span className="text-fur">Dere svarte ikke 😴</span>;
  else if (!scored && !pts) verdict = <span className="text-fur">{t.notScored}</span>;
  else if (pts > 0) verdict = <b className="text-ok">{full ? cheer : t.partial} {t.youGot(pts)}</b>;
  else verdict = <b className="text-tartan">{roast}</b>;

  if (data.vote) return <Vote data={data} id={id} onVoted={onVoted} />;

  return (
    <section className="rise space-y-4">
      {pts > 0 && <Confetti />}
      <div className="card p-5">
        <p className="font-display text-xl font-bold">{q.revealText ?? q.shared.text}</p>
      </div>
      {q.type === "choice" && q.options && (
        <div className="grid gap-2">
          {q.options.map((o, i) => (
            <div
              key={i}
              className={`flex min-h-12 items-center gap-2 rounded-xl px-4 py-2 font-semibold ${i === q.correct ? "bg-ok text-night" : data.answer?.value?.choice === i ? "bg-tartan" : "bg-white/5 opacity-60"}`}
            >
              <span className="opacity-60">{String.fromCharCode(65 + i)}</span> {o} {i === q.correct ? "✓" : ""}
            </div>
          ))}
        </div>
      )}
      {(q.type === "number" || q.type === "text") && q.correct !== null && q.correct !== undefined && (
        <div className="card p-4 text-center">
          <p className="text-sm uppercase tracking-widest text-fur">{t.correctWas}</p>
          <p className="font-display text-3xl font-black text-gold">{String(q.correct)}</p>
          {data.answer?.value && (
            <p className="mt-1 text-fur">Dere svarte: {data.answer.value.text ?? data.answer.value.number}</p>
          )}
        </div>
      )}
      {(q.type === "song" || q.type === "songtext") && data.song && (
        <div className="card flex items-center gap-4 p-4">
          {data.song.coverUrl && <img src={data.song.coverUrl} alt="" className="h-20 w-20 rounded-lg" />}
          <div>
            <p className="font-display text-xl font-black">{data.song.title}</p>
            <p className="text-fur">{data.song.artist}</p>
          </div>
        </div>
      )}
      {q.type === "songtext" && data.song?.answer && (
        <div className="card p-4 text-center">
          <p className="text-sm uppercase tracking-widest text-fur">{t.correctWas}</p>
          <p className="font-display text-3xl font-black text-gold">{data.song.answer}</p>
          {data.answer?.value?.text && <p className="mt-1 text-fur">Dere svarte: {data.answer.value.text}</p>}
        </div>
      )}
      {q.note && <p className="text-center text-sm text-fur">{q.note}</p>}
      <p className="pop text-center text-2xl">{verdict}</p>
      <p className="text-center text-sm text-snow/40">{t.waitingForNext}</p>
    </section>
  );
}

// ---------------------------------------------------------------- leaderboard + podium [F-4, SC-4, SC-7]
function Board({ list, podium }: { list: BoardEntry[]; podium: boolean }) {
  const top = list.slice(0, 3);
  const medal = ["🥇", "🥈", "🥉"];
  return (
    <section className="rise mt-4">
      {podium && <Confetti count={160} />}
      <h2 className="mb-4 text-center text-3xl font-black">{podium ? t.podium : t.leaderboard}</h2>
      {podium && (
        <div className="mb-6 flex items-end justify-center gap-2">
          {[1, 0, 2].map((i) =>
            top[i] ? (
              <div key={i} className="pop flex w-1/3 flex-col items-center" style={{ animationDelay: `${(2 - i) * 0.25}s` }}>
                <div className="text-4xl">{medal[top[i].rank - 1] ?? "🎖️"}</div>
                <div className="truncate font-display font-black">{top[i].name}</div>
                <div className="tartan flex w-full items-start justify-center rounded-t-xl pt-2 font-display font-black" style={{ height: [110, 80, 60][i] }}>
                  {top[i].points}
                </div>
              </div>
            ) : null,
          )}
        </div>
      )}
      <ol className="space-y-2">
        {list.map((e) => (
          <li key={e.name} className={`flex items-center justify-between rounded-xl px-4 py-3 ${e.me ? "bg-gold font-bold text-night" : "bg-navy"}`}>
            <span>
              <span className="mr-3 inline-block w-6 text-right tabular-nums opacity-70">{e.rank}.</span>
              {e.name} {e.me && `(${t.you})`}
            </span>
            <span className="font-display font-black tabular-nums">{e.points}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
