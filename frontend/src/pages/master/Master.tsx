// Quizmaster console #/master (design.md §12) [A-1, S-1, S-5, F-*, QM-*, SC-*, T-4, T-7]
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { API_ENV, ApiError, IS_LIVE, api, store } from "../../api";
import QR, { joinLink } from "../../components/QR";
import { usePoll } from "../../usePoll";
import type { MasterView, SessionListItem } from "../../views";
import Groups from "./Groups";
import Live from "./Live";
import Music from "./Music";
import Questions from "./Questions";
import Scores from "./Scores";
import TestTools from "./TestTools";

export type MasterCtx = {
  pin: string;
  code: string;
  data: MasterView;
  call: <T = MasterView>(method: string, path: string, body?: unknown) => Promise<T | null>;
  refresh: () => void;
};

type Tab = "live" | "groups" | "music" | "questions" | "scores" | "test";

export default function Master() {
  const [pin, setPin] = useState<string | null>(() => store.get<string>("masterPin"));
  if (!pin) return <Login onOk={(p) => (store.set("masterPin", p), setPin(p))} />;
  return <Console pin={pin} logout={() => (store.remove("masterPin"), setPin(null))} />;
}

function Login({ onOk }: { onOk: (pin: string) => void }) {
  const [pin, setPin] = useState("");
  const [err, setErr] = useState<string | null>(null);
  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      await api("GET", "/master/whoami", { token: pin.trim() });
      onOk(pin.trim());
    } catch (e) {
      setErr(e instanceof ApiError && e.status === 429 ? "For mange forsøk, vent ett minutt ⏳" : "Feil PIN 🙅");
    }
  }
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-4 p-6">
      <h1 className="text-center text-4xl font-black">🎅 Quizmaster</h1>
      <form onSubmit={submit} className="card space-y-3 p-5">
        <input
          type="password"
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          placeholder="Quizmaster-PIN"
          autoFocus
          className="w-full rounded-xl bg-night px-4 py-3 text-center text-2xl tracking-widest focus:outline-none focus:ring-2 focus:ring-gold"
        />
        {err && <p className="text-center font-semibold text-tartan">{err}</p>}
        <button className="btn btn-primary w-full">Logg inn</button>
      </form>
    </main>
  );
}

function Console({ pin, logout }: { pin: string; logout: () => void }) {
  const [code, setCode] = useState<string | null>(() => store.get<string>("masterSession"));
  const [tab, setTab] = useState<Tab>("live");
  const [toast, setToast] = useState<string | null>(null);

  const call = useCallback(
    async <T,>(method: string, path: string, body?: unknown): Promise<T | null> => {
      try {
        return await api<T>(method, path, { token: pin, body });
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) logout();
        setToast(e instanceof ApiError ? `${e.code}${e.message && e.message !== e.code ? `: ${e.message}` : ""}` : "Nettverksfeil 📶");
        setTimeout(() => setToast(null), 4000);
        return null;
      }
    },
    [pin, logout],
  );

  const pick = (c: string | null) => {
    if (c) store.set("masterSession", c);
    else store.remove("masterSession");
    setCode(c);
    setTab("live");
  };

  return (
    <div className="min-h-dvh pb-16">
      <div className="mx-auto max-w-3xl px-4 pt-3">
        {toast && <div className="pop fixed inset-x-4 bottom-4 z-50 mx-auto max-w-md rounded-xl bg-tartan px-4 py-3 text-center font-semibold shadow-xl">⚠️ {toast}</div>}
        {code ? (
          <SessionConsole key={code} pin={pin} code={code} tab={tab} setTab={setTab} call={call} leave={() => pick(null)} />
        ) : (
          <>
            <SessionPicker call={call} pick={pick} logout={logout} />
            <div className="mt-8">
              <h2 className="mb-3 text-2xl font-black">Spørsmål</h2>
              <Questions call={call} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function SessionPicker({ call, pick, logout }: { call: MasterCtx["call"]; pick: (c: string) => void; logout: () => void }) {
  const [list, setList] = useState<SessionListItem[] | null>(null);
  useEffect(() => {
    call<{ sessions: SessionListItem[] }>("GET", "/master/sessions").then((r) => r && setList(r.sessions));
  }, [call]);
  async function create() {
    const r = await call<{ code: string }>("POST", "/master/sessions");
    if (r) pick(r.code);
  }
  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-black">🎅 Quizmaster</h1>
        <button className="text-sm text-snow/50 underline" onClick={logout}>
          Logg ut
        </button>
      </div>
      <button className="btn btn-primary w-full text-xl" onClick={create}>
        ＋ Ny quiz (ny kode)
      </button>
      <div className="space-y-2">
        {list?.length === 0 && <p className="text-fur">Ingen quizer ennå.</p>}
        {list?.map((s) => (
          <button key={s.code} onClick={() => pick(s.code)} className="card flex w-full items-center justify-between p-4 text-left">
            <span className="font-display text-2xl font-black tracking-widest text-gold">{s.code}</span>
            <span className="text-sm text-fur">
              {s.players} spillere · {s.status} · {s.phase} · {new Date(s.created_at).toLocaleString("nb-NO", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

function SessionConsole({
  pin,
  code,
  tab,
  setTab,
  call,
  leave,
}: {
  pin: string;
  code: string;
  tab: Tab;
  setTab: (t: Tab) => void;
  call: MasterCtx["call"];
  leave: () => void;
}) {
  const fetcher = useCallback(
    // the master sees players' online dots (lastSeen), which don't bump the version → the 30 s full view refreshes them
    (signal: AbortSignal, since: string) => api<MasterView>("GET", `/master/s/${code}` + (since ? `?${since}` : ""), { token: pin, signal }),
    [code, pin],
  );
  const { data, offline, refresh } = usePoll(fetcher);
  const [showQr, setShowQr] = useState(false);
  // stable across polls: a new function per render made the Spørsmål tab reload → refresh → reload … (~1 req/s, 25 Dec)
  const callAndRefresh = useCallback<MasterCtx["call"]>(
    async (m, p, b) => {
      const r = await call(m, p, b);
      refresh();
      return r as never;
    },
    [call, refresh],
  );
  if (!data) return <p className="p-10 text-center text-xl">Laster {code}…</p>;

  const ctx: MasterCtx = {
    pin,
    code,
    data,
    refresh,
    call: callAndRefresh,
  };
  const tabs: [Tab, string][] = [
    ["live", "🎬 Live"],
    ["groups", "👥 Grupper"],
    ["music", "🎵 Musikk"],
    ["questions", "❓ Spørsmål"],
    ["scores", "🏆 Poeng"],
    ...(!IS_LIVE ? ([["test", "🧪 Test"]] as [Tab, string][]) : []),
  ];

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <button className="text-sm text-snow/50 underline" onClick={leave}>
          ← Quizer
        </button>
        <button onClick={() => setShowQr(!showQr)} className="font-display text-3xl font-black tracking-[0.25em] text-gold">
          {code} <span className="text-base tracking-normal">{showQr ? "▲" : "QR ▼"}</span>
        </button>
        <span className="text-sm text-fur">
          {data.players.length} spillere{offline ? " · 📶 offline" : ""}
        </span>
      </header>
      {showQr && (
        <div className="card mt-3 flex flex-col items-center gap-2 p-4">
          <QR code={code} size={240} />
          <a className="break-all text-center text-xs text-fur underline" href={joinLink(code)} target="_blank">
            {joinLink(code)}
          </a>
          <a className="btn btn-ghost mt-1 text-base" href={`#/screen?code=${code}`} target="_blank">
            🖥️ Åpne storskjerm
          </a>
        </div>
      )}
      <nav className="sticky z-20 -mx-4 mt-3 flex gap-1 overflow-x-auto bg-night/95 px-4 py-2 backdrop-blur" style={{ top: IS_LIVE ? 0 : 28 }}>
        {tabs.map(([k, label]) => (
          <button
            key={k}
            onClick={() => setTab(k)}
            className={`shrink-0 rounded-full px-4 py-2 font-display font-bold ${tab === k ? "bg-gold text-night" : "bg-white/5"}`}
          >
            {label}
          </button>
        ))}
      </nav>
      <div className="mt-3">
        {tab === "live" && <Live ctx={ctx} />}
        {tab === "groups" && <Groups ctx={ctx} />}
        {tab === "music" && <Music ctx={ctx} />}
        {tab === "questions" && <Questions call={ctx.call} />}
        {tab === "scores" && <Scores ctx={ctx} />}
        {tab === "test" && !IS_LIVE && <TestTools ctx={ctx} />}
      </div>
      <p className="mt-10 text-center text-xs text-snow/30">miljø: {API_ENV}</p>
    </>
  );
}
