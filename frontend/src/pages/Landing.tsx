// Landing page: hero photo, countdown, categories, join form [L-1..L-10]
import { useEffect, useState, type FormEvent } from "react";
import hero from "../../../images/main-image.jpeg";
import { ApiError, api } from "../api";
import Countdown from "../components/Countdown";
import Snow from "../components/Snow";
import { CATEGORY, SHOW_HERO, t } from "../copy";
import { getIdentity, setIdentity, type Identity } from "../identity";
import { CATEGORIES } from "../../../shared/types";

const ALPHABET = /[^ABCDEFGHJKMNPQRSTUVWXYZ23456789]/g;
const cleanCode = (s: string) => s.toUpperCase().replace(ALPHABET, "").slice(0, 5); // codes never contain 0/O/1/I/L

function codeFromUrl() {
  const q = new URLSearchParams(location.search).get("code") ?? new URLSearchParams(location.hash.split("?")[1] ?? "").get("code");
  return cleanCode(q ?? "");
}

export default function Landing() {
  const [code, setCode] = useState(codeFromUrl);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resume, setResume] = useState<Identity | null>(null);

  // A stored identity for a still-open session → "Fortsett som …" [L-8]
  useEffect(() => {
    const id = getIdentity();
    if (!id) return;
    api<{ exists: boolean; joinable?: boolean }>("GET", `/s/${id.code}`)
      .then((r) => r.exists && r.joinable && setResume(id))
      .catch(() => {});
  }, []);

  async function join(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (code.length !== 5) return setError(t.errors.unknown_code);
    if (!name.trim()) return setError(t.errors.name_required);
    setBusy(true);
    try {
      const info = await api<{ exists: boolean; joinable?: boolean }>("GET", `/s/${code}`);
      if (!info.exists) throw new ApiError(404, "unknown_code");
      if (!info.joinable) throw new ApiError(410, "session_finished");
      const r = await api<Identity>("POST", `/s/${code}/join`, { body: { name: name.trim() } });
      setIdentity({ code: r.code, playerId: r.playerId, token: r.token, name: r.name });
      location.hash = "#/play";
    } catch (err) {
      const c = err instanceof ApiError ? err.code : "network";
      setError(t.errors[c] ?? t.errors.network);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="min-h-dvh bg-night">
      {/* Hero [L-1]. Phones: the whole photo (all 7 must be visible), title above, countdown below.
          Wide screens: full-bleed with everything over the photo. */}
      <section className="relative overflow-hidden sm:h-[72dvh]">
        <Snow />
        <h1 className="rise relative z-10 px-5 pb-3 pt-7 text-center font-display text-4xl font-black tracking-tight drop-shadow-[0_2px_10px_rgb(0_0_0/0.7)] sm:absolute sm:inset-x-0 sm:top-0 sm:text-6xl">
          {t.title} <span className="inline-block">🎄</span>
        </h1>
        <div className="relative sm:absolute sm:inset-0">
          {SHOW_HERO ? (
            <img src={hero} alt={t.heroAlt} className="block aspect-[1078/728] w-full object-cover sm:aspect-auto sm:h-full sm:object-[50%_30%]" />
          ) : (
            <div aria-hidden className="flex aspect-[16/9] w-full items-center justify-center gap-4 bg-gradient-to-b from-navy to-night text-7xl sm:aspect-auto sm:h-full sm:text-9xl">
              <span>🎄</span><span>🎁</span><span>⛄</span><span>🎅</span>
            </div>
          )}
          <div className="absolute inset-0 bg-gradient-to-b from-night/60 via-transparent to-night sm:from-night/40" />
        </div>
        <div className="relative z-10 pb-6 pt-2 sm:absolute sm:inset-x-0 sm:bottom-0">
          <Countdown />
        </div>
      </section>

      <div className="tartan tartan-band" />

      <section className="mx-auto max-w-md px-5 pb-16 pt-6">
        {/* Categories teaser [L-5] */}
        <div className="mb-6 grid grid-cols-3 gap-2 text-center">
          {CATEGORIES.map((c) => (
            <div key={c} className="card px-2 py-3">
              <div className="text-3xl">{CATEGORY[c].emoji}</div>
              <div className="font-display text-[0.8rem] font-bold leading-tight sm:text-sm" style={{ color: CATEGORY[c].color }}>
                {CATEGORY[c].name}
              </div>
            </div>
          ))}
        </div>

        {resume && (
          <a href="#/play" className="btn btn-gold mb-4 w-full">
            {t.continueAs(resume.name)}
          </a>
        )}

        {/* Join form [L-4, L-6, L-7, L-10] */}
        <form onSubmit={join} className="card space-y-4 p-5">
          <label className="block">
            <span className="mb-1 block text-sm font-semibold uppercase tracking-widest text-fur">{t.code}</span>
            <input
              value={code}
              onChange={(e) => setCode(cleanCode(e.target.value))}
              placeholder="JUL7K"
              autoCapitalize="characters"
              autoCorrect="off"
              autoComplete="off"
              spellCheck={false}
              inputMode="text"
              maxLength={5}
              className="w-full rounded-xl bg-night/80 px-4 py-3 text-center font-display text-4xl font-black uppercase tracking-[0.4em] text-gold placeholder:text-snow/15 focus:outline-none focus:ring-2 focus:ring-gold"
            />
          </label>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold uppercase tracking-widest text-fur">{t.name}</span>
            <input
              value={name}
              onChange={(e) => setName(e.target.value.slice(0, 24))}
              placeholder="Ola"
              autoComplete="nickname"
              enterKeyHint="go"
              className="w-full rounded-xl bg-night/80 px-4 py-3 text-xl font-semibold placeholder:text-snow/25 focus:outline-none focus:ring-2 focus:ring-gold"
            />
          </label>
          {error && <p className="wiggle rounded-lg bg-tartan/30 px-3 py-2 text-center font-semibold">{error}</p>}
          <button type="submit" disabled={busy} className="btn btn-primary w-full">
            {busy ? t.joining : t.join}
          </button>
        </form>
      </section>
    </main>
  );
}
