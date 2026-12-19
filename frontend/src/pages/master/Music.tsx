// 🎵 Musikk tab: Spotify song library + manual song per phone (group × A/B) [Q-4e, Q-4f, Q-6]
import { useCallback, useEffect, useRef, useState } from "react";
import type { Question } from "../../../../shared/types";
import { API_URL } from "../../api";
import type { Clip } from "../../views";
import type { MasterCtx } from "./Master";

const MUSIC_ROUND = 1;

export default function Music({ ctx }: { ctx: MasterCtx }) {
  const { data: d, code } = ctx;
  const [clips, setClips] = useState<Clip[]>([]);
  const [questions, setQuestions] = useState<Question[]>([]);
  const [links, setLinks] = useState("");
  const [adding, setAdding] = useState(false);
  const [report, setReport] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [c, q] = await Promise.all([ctx.call<{ clips: Clip[] }>("GET", "/master/clips"), ctx.call<{ questions: Question[] }>("GET", "/master/questions")]);
    if (c) setClips(c.clips);
    if (q) setQuestions(q.questions.filter((x) => x.category === "music" && x.type === "song" && x.active));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    load();
  }, [load]);

  async function add() {
    setAdding(true);
    const r = await ctx.call<{ added: Clip[]; errors: { input: string; error: string }[] }>("POST", "/master/clips", { links });
    setAdding(false);
    if (r) {
      setReport(`✓ ${r.added.length} låt(er) lagt til${r.errors.length ? ` · ⚠️ ${r.errors.map((e) => `${e.input.slice(0, 30)}: ${e.error}`).join(" · ")}` : ""}`);
      if (!r.errors.length) setLinks("");
      load();
    }
  }

  // ---- the grid
  const inMusicRound = d.session.round === MUSIC_ROUND && d.session.status !== "lobby";
  const groupCount = inMusicRound ? d.groups.length : Math.max(1, Math.floor(d.players.length / 2));
  const cols = Array.from({ length: groupCount }, (_, i) => i + 1).flatMap((g) => (["A", "B"] as const).map((slot) => ({ g, slot })));
  const cell = (qid: string, g: number, slot: string) => d.assignments.find((a) => a.questionId === qid && a.groupNo === g && a.slot === slot);
  const assign = (questionId: string, groupNo: number, slot: "A" | "B", clipId: string | null) =>
    ctx.call("PUT", `/master/s/${code}/assignments`, { questionId, groupNo, slot, clipId });

  function warnings(qi: number, g: number, slot: "A" | "B"): string[] {
    const q = questions[qi];
    const a = cell(q.id, g, slot);
    if (!a) return ["tom"];
    const w: string[] = [];
    const sameRow = cols.filter((c) => !(c.g === g && c.slot === slot)).some((c) => cell(q.id, c.g, c.slot)?.clipId === a.clipId);
    if (sameRow) w.push("dobbel");
    const heard = questions.slice(0, qi).some((pq) => cell(pq.id, g, slot)?.clipId === a.clipId);
    if (heard) w.push("hørt før");
    return w;
  }

  async function fillRandom() {
    if (!clips.length) return;
    if (!confirm("Fylle alle TOMME felt med tilfeldige låter? (Ferdig utfylte felt røres ikke.)")) return;
    const usedInRound = new Set(d.assignments.filter((a) => questions.some((q) => q.id === a.questionId)).map((a) => a.clipId));
    const pool = [...clips].sort(() => Math.random() - 0.5);
    const fresh = pool.filter((c) => !usedInRound.has(c.id));
    const pickOrder = [...fresh, ...pool];
    let k = 0;
    for (const q of questions)
      for (const c of cols) {
        if (cell(q.id, c.g, c.slot)) continue;
        await assign(q.id, c.g, c.slot, pickOrder[k++ % pickOrder.length].id);
      }
  }

  const empties = questions.reduce((n, q) => n + cols.filter((c) => !cell(q.id, c.g, c.slot)).length, 0);

  return (
    <section className="space-y-6">
      {/* library */}
      <div className="card space-y-3 p-4">
        <h3 className="text-xl font-black">🎶 Låtbibliotek ({clips.length})</h3>
        <textarea
          className="w-full rounded-xl bg-night p-3 text-sm focus:outline-none focus:ring-2 focus:ring-gold"
          rows={4}
          placeholder={"Lim inn Spotify-lenker, én per linje\nhttps://open.spotify.com/track/…"}
          value={links}
          onChange={(e) => setLinks(e.target.value)}
        />
        <button className="btn btn-primary w-full text-base" disabled={adding || !links.trim()} onClick={add}>
          {adding ? "Henter fra Spotify…" : "＋ Legg til låter"}
        </button>
        {report && <p className="text-sm">{report}</p>}
        <ul className="max-h-[50vh] space-y-1 overflow-y-auto">
          {clips.map((c) => (
            <ClipRow key={c.id} clip={c} pin={ctx.pin} onEdit={async (title, artist) => (await ctx.call("PUT", `/master/clips/${c.id}`, { title, artist }), load())} onDelete={async () => confirm(`Slette «${c.title}»?`) && (await ctx.call("DELETE", `/master/clips/${c.id}`), load())} />
          ))}
        </ul>
      </div>

      {/* grid */}
      <div className="space-y-3">
        <h3 className="text-xl font-black">🎧 Låt per mobil</h3>
        <p className="text-sm text-fur">
          {inMusicRound
            ? `Musikkrunden er i gang: ${groupCount} grupper.`
            : `Forhåndsutfylling for ${groupCount} grupper (${d.players.length} spillere ÷ 2). Gruppenumrene er de samme når runden starter, uansett hvem som havner hvor.`}{" "}
          A og B i samme gruppe bør få ulike låter.
        </p>
        {!questions.length && <p className="text-tartan">Ingen aktive låtspørsmål. Lag et under ❓ Spørsmål (kategori Musikk, type Låt).</p>}
        {questions.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-ghost text-base" disabled={!clips.length || !empties} onClick={fillRandom}>
              🎲 Fyll tomme felt tilfeldig ({empties})
            </button>
          </div>
        )}
        {questions.map((q, qi) => (
          <div key={q.id} className="card space-y-2 p-3">
            <p className="font-semibold">
              {qi + 1}. {q.shared.text}
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 [&>*]:min-w-0">
              {cols.map(({ g, slot }) => {
                const a = cell(q.id, g, slot);
                const w = warnings(qi, g, slot);
                return (
                  <label key={`${g}${slot}`} className={`flex min-w-0 items-center gap-2 rounded-lg p-2 ${w.length ? "bg-tartan/25" : "bg-white/5"}`}>
                    <span className="w-12 shrink-0 font-bold text-gold">
                      G{g} {slot}
                    </span>
                    <select className="w-0 min-w-0 flex-1 rounded bg-night px-2 py-2 text-sm" value={a?.clipId ?? ""} onChange={(e) => assign(q.id, g, slot, e.target.value || null)}>
                      <option value="">— velg låt —</option>
                      {clips.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.artist} – {c.title}
                        </option>
                      ))}
                    </select>
                    {w.length > 0 && <span className="shrink-0 text-xs">⚠️ {w.join(", ")}</span>}
                  </label>
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function ClipRow({ clip, pin, onEdit, onDelete }: { clip: Clip; pin: string; onEdit: (t: string, a: string) => void; onDelete: () => void }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  async function toggle() {
    if (playing) {
      audio.current?.pause();
      setPlaying(false);
      return;
    }
    const r = await fetch(`${API_URL}/master/clips/${clip.id}/audio`, { headers: { Authorization: `Bearer ${pin}` } });
    if (!r.ok) return alert("Fikk ikke hentet forhåndslytting");
    audio.current = new Audio(URL.createObjectURL(await r.blob()));
    audio.current.onended = () => setPlaying(false);
    audio.current.play();
    setPlaying(true);
  }
  useEffect(() => () => audio.current?.pause(), []);
  return (
    <li className="flex items-center gap-2 rounded-lg bg-white/5 p-2">
      {clip.coverUrl && <img src={clip.coverUrl} alt="" className="h-10 w-10 rounded" />}
      <button className="min-w-0 flex-1 text-left" onClick={() => {
        const t = prompt("Tittel (brukes i poengsettingen):", clip.title);
        if (t === null) return;
        const a = prompt("Artist:", clip.artist);
        if (a !== null) onEdit(t, a);
      }}>
        <p className="truncate font-semibold">{clip.title}</p>
        <p className="truncate text-sm text-fur">{clip.artist}</p>
      </button>
      <button className="rounded bg-white/10 px-3 py-2" onClick={toggle}>
        {playing ? "⏸" : "▶"}
      </button>
      <button className="px-2 text-tartan" onClick={onDelete}>
        ✕
      </button>
    </li>
  );
}
