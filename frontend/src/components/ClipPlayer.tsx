// Hidden song player (design.md §6.1) [Q-4a, Q-4c, Q-4d]
// Fetches this phone's clip as raw audio, plays it with Web Audio: no <audio> element, no Media
// Session, so no title on screen or lock screen. Only a pulsing 🎵 and "Spill av igjen".
import { useEffect, useRef, useState } from "react";
import { API_URL } from "../api";

let ctx: AudioContext | null = null;
function audioContext() {
  // iPhone: play even with the silent switch on, where Safari supports it
  const nav = navigator as Navigator & { audioSession?: { type: string } };
  if (nav.audioSession) nav.audioSession.type = "playback";
  ctx ??= new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
  return ctx;
}

type State = "loading" | "ready" | "playing" | "error";

export default function ClipPlayer({ code, token, clipKey, startS = 0, lengthS = null }: { code: string; token: string; clipKey: string; startS?: number; lengthS?: number | null }) {
  const [state, setState] = useState<State>("loading");
  const [progress, setProgress] = useState(0);
  const bytes = useRef<ArrayBuffer | null>(null);
  const buffer = useRef<AudioBuffer | null>(null);
  const source = useRef<AudioBufferSourceNode | null>(null);
  const raf = useRef<number>(0);

  // Preload as soon as the question is open (no tap needed to download)
  useEffect(() => {
    let dead = false;
    setState("loading");
    buffer.current = null;
    fetch(`${API_URL}/s/${code}/clip`, { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" })
      .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)))
      .then((b) => {
        if (dead) return;
        bytes.current = b;
        setState("ready");
      })
      .catch(() => !dead && setState("error"));
    return () => {
      dead = true;
      stop();
    };
  }, [code, token, clipKey]); // eslint-disable-line react-hooks/exhaustive-deps

  function stop() {
    cancelAnimationFrame(raf.current);
    try {
      source.current?.stop();
    } catch {
      /* already stopped */
    }
    source.current = null;
  }

  async function play() {
    const ac = audioContext();
    await ac.resume(); // inside the tap: unlocks audio on iOS [Q-4c]
    if (!buffer.current && bytes.current) buffer.current = await ac.decodeAudioData(bytes.current.slice(0));
    if (!buffer.current) return;
    stop();
    const src = ac.createBufferSource();
    src.buffer = buffer.current;
    src.connect(ac.destination);
    const started = ac.currentTime;
    const from = Math.min(startS, Math.max(0, buffer.current.duration - 1));
    const dur = Math.min(lengthS ?? Infinity, buffer.current.duration - from);
    src.onended = () => {
      if (source.current === src) {
        setState("ready");
        setProgress(0);
        cancelAnimationFrame(raf.current);
      }
    };
    src.start(0, from, dur); // only the hint: from `startS`, for `lengthS` seconds
    source.current = src;
    setState("playing");
    const tick = () => {
      setProgress(Math.min(1, (ac.currentTime - started) / dur));
      raf.current = requestAnimationFrame(tick);
    };
    tick();
  }

  const r = 54;
  const c = 2 * Math.PI * r;
  return (
    <div className="card flex flex-col items-center gap-3 p-5 text-center">
      <button
        onClick={() => (state === "playing" ? (stop(), setState("ready"), setProgress(0)) : play())}
        disabled={state === "loading" || state === "error"}
        className="relative h-32 w-32 rounded-full disabled:opacity-60"
        aria-label={state === "playing" ? "Stopp" : "Spill av"}
      >
        <svg viewBox="0 0 120 120" className="absolute inset-0 -rotate-90">
          <circle cx="60" cy="60" r={r} fill="none" stroke="rgb(255 255 255 / .12)" strokeWidth="8" />
          <circle cx="60" cy="60" r={r} fill="none" stroke="#E8C468" strokeWidth="8" strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - progress)} />
        </svg>
        <span className={`absolute inset-3 flex items-center justify-center rounded-full bg-tartan text-6xl ${state === "playing" ? "pulse" : ""}`}>
          {state === "loading" ? "⏳" : state === "error" ? "⚠️" : state === "playing" ? "🎵" : "▶"}
        </span>
      </button>
      <p className="font-display text-lg font-bold">
        {state === "loading" && "Henter låta di…"}
        {state === "ready" && (progress === 0 ? `Trykk for å høre låta${lengthS ? ` (${lengthS} sek)` : ""} 🎧` : "Spill av igjen")}
        {state === "playing" && "Lytt godt… (trykk for å stoppe)"}
        {state === "error" && "Fikk ikke hentet låta. Si fra til quizmasteren!"}
      </p>
      <p className="text-xs text-fur">Skru opp lyden 🔊 · ingen lyd? Slå av lydløs-bryteren 🔕</p>
    </div>
  );
}
