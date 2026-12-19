// Question bank: list per category, editor, reorder, active toggle, export/import [QM-1, QM-3, T-4]
import { useCallback, useEffect, useState } from "react";
import { CATEGORIES, TYPES_BY_CATEGORY, type Category, type Question, type QuestionType } from "../../../../shared/types";
import { API_ENV } from "../../api";
import { CATEGORY } from "../../copy";
import type { MasterCtx } from "./Master";

type Call = MasterCtx["call"];
const TYPE_LABEL: Record<QuestionType, string> = {
  choice: "Flervalg",
  text: "Fritekst (du dømmer)",
  number: "Tall (nærmest vinner)",
  song: "Låt: artist + tittel",
  songtext: "Låt → kategori (f.eks. sted)",
  challenge: "Utfordring (du dømmer)",
};

type Draft = {
  id?: string;
  category: Category;
  type: QuestionType;
  text: string;
  image: string;
  split: boolean;
  partA: string;
  partB: string;
  optionsHolder: "A" | "B" | "both" | "none";
  answerSlot: "A" | "B" | "any" | "solo";
  songMode: "pass" | "each";
  options: string[];
  correctIndex: number;
  correctValue: string;
  aliases: string;
  note: string;
  points: string;
  timeLimitS: string;
  clipS: string;
  vote: boolean;
  active: boolean;
};

const empty = (category: Category = "basic"): Draft => ({
  category,
  type: TYPES_BY_CATEGORY[category][0],
  text: "",
  image: "",
  split: false,
  partA: "",
  partB: "",
  optionsHolder: "B",
  answerSlot: "any",
  songMode: "pass",
  options: ["", "", "", ""],
  correctIndex: 0,
  correctValue: "",
  aliases: "",
  note: "",
  points: "1",
  timeLimitS: "",
  clipS: "",
  vote: false,
  active: true,
});

function toDraft(q: Question): Draft {
  const holder = q.partA?.showsOptions && q.partB?.showsOptions ? "both" : q.partA?.showsOptions ? "A" : q.partB?.showsOptions ? "B" : "none";
  return {
    id: q.id,
    category: q.category,
    type: q.type,
    text: q.shared.text ?? "",
    image: q.shared.image ?? "",
    split: !!(q.partA && q.partB),
    partA: q.partA?.text ?? "",
    partB: q.partB?.text ?? "",
    optionsHolder: holder,
    answerSlot: q.answerSlot === "each" || q.answerSlot === "pass" ? "any" : q.answerSlot,
    songMode: q.answerSlot === "each" ? "each" : "pass",
    options: q.options ?? ["", "", "", ""],
    correctIndex: typeof q.answer?.correct === "number" && q.type === "choice" ? q.answer.correct : 0,
    correctValue: q.type !== "choice" && q.answer?.correct !== undefined ? String(q.answer.correct) : "",
    aliases: (q.answer?.aliases ?? []).join(", "),
    note: q.answer?.note ?? "",
    points: String(q.points),
    timeLimitS: q.timeLimitS ? String(q.timeLimitS) : "",
    clipS: q.clipS ? String(q.clipS) : "",
    vote: !!q.answer?.vote,
    active: q.active,
  };
}

function toBody(d: Draft) {
  const shows = (slot: "A" | "B") => d.type === "choice" && (d.optionsHolder === slot || d.optionsHolder === "both");
  const options = d.type === "choice" ? d.options.map((o) => o.trim()).filter(Boolean) : null;
  let correct: number | string | undefined;
  if (d.type === "choice") correct = d.correctIndex;
  if (d.type === "number") correct = Number(d.correctValue.replace(",", "."));
  if (d.type === "text") correct = d.correctValue.trim();
  return {
    category: d.category,
    type: d.type,
    shared: { text: d.text.trim(), image: d.image.trim() || undefined },
    partA: d.split ? { text: d.partA.trim(), showsOptions: shows("A") || undefined } : null,
    partB: d.split ? { text: d.partB.trim(), showsOptions: shows("B") || undefined } : null,
    answerSlot: d.type === "song" ? d.songMode : d.type === "songtext" ? "pass" : d.type === "challenge" ? "any" : d.answerSlot,
    options,
    answer:
      d.type === "song" || d.type === "songtext" || d.type === "challenge"
        ? d.note.trim()
          ? { note: d.note.trim() }
          : null
        : { correct, aliases: d.aliases.split(",").map((a) => a.trim()).filter(Boolean), note: d.note.trim() || undefined, vote: d.type === "text" && d.vote ? true : undefined },
    points: Number(d.points.replace(",", ".")) || 1,
    timeLimitS: d.timeLimitS ? Number(d.timeLimitS) : null,
    clipS: (d.type === "song" || d.type === "songtext") && d.clipS ? Number(d.clipS) : null,
    active: d.active,
  };
}

export default function Questions({ call }: { call: Call }) {
  const [list, setList] = useState<Question[] | null>(null);
  const [editing, setEditing] = useState<Draft | null>(null);
  const load = useCallback(() => call<{ questions: Question[] }>("GET", "/master/questions").then((r) => r && setList(r.questions)), [call]);
  useEffect(() => {
    load();
  }, [load]);

  async function save(d: Draft) {
    const body = toBody(d);
    const r = d.id ? await call("PUT", `/master/questions/${d.id}`, body) : await call("POST", "/master/questions", body);
    if (r) {
      setEditing(null);
      load();
    }
  }
  async function remove(q: Question) {
    if (!confirm(`Slette «${q.shared.text?.slice(0, 40)}»?`)) return;
    await call("DELETE", `/master/questions/${q.id}`);
    load();
  }
  async function move(cat: Category, idx: number, dir: -1 | 1) {
    const ids = (list ?? []).filter((q) => q.category === cat).map((q) => q.id);
    const j = idx + dir;
    if (j < 0 || j >= ids.length) return;
    [ids[idx], ids[j]] = [ids[j], ids[idx]];
    await call("POST", "/master/questions/reorder", { ids });
    load();
  }
  async function toggle(q: Question) {
    await call("PUT", `/master/questions/${q.id}`, { active: !q.active });
    load();
  }
  async function exportJson() {
    const r = await call("GET", "/master/questions/export");
    if (!r) return;
    const blob = new Blob([JSON.stringify(r, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `julebord-sporsmal-${API_ENV}-${new Date().toISOString().slice(0, 16).replace(":", "")}.json`;
    a.click();
  }
  async function importJson(file: File) {
    try {
      const parsed = JSON.parse(await file.text());
      const questions = parsed.questions ?? parsed;
      const replace = confirm(`Importere ${questions.length} spørsmål til ${API_ENV.toUpperCase()}.\n\nOK = ERSTATT alle spørsmål\nAvbryt = legg til / oppdater (flett)`);
      const r = await call("POST", "/master/questions/import", { questions, mode: replace ? "replace" : "merge" });
      if (r) alert(`Importert ✓`);
      load();
    } catch {
      alert("Fila er ikke gyldig JSON");
    }
  }

  if (editing) return <Editor draft={editing} onCancel={() => setEditing(null)} onSave={save} />;
  if (!list) return <p className="text-fur">Laster spørsmål…</p>;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-ghost text-base" onClick={exportJson}>
          ⬇️ Eksporter
        </button>
        <label className="btn btn-ghost cursor-pointer text-base">
          ⬆️ Importer
          <input type="file" accept="application/json" className="hidden" onChange={(e) => e.target.files?.[0] && importJson(e.target.files[0])} />
        </label>
      </div>
      {CATEGORIES.map((cat) => {
        const qs = list.filter((q) => q.category === cat);
        return (
          <div key={cat}>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xl font-black" style={{ color: CATEGORY[cat].color }}>
                {CATEGORY[cat].emoji} {CATEGORY[cat].name} <span className="text-sm text-fur">({qs.filter((q) => q.active).length} aktive)</span>
              </h3>
              <button className="btn btn-ghost min-h-10 px-3 py-1 text-base" onClick={() => setEditing(empty(cat))}>
                ＋ Nytt
              </button>
            </div>
            <ol className="space-y-2">
              {qs.map((q, i) => (
                <li key={q.id} className={`card flex items-center gap-2 p-3 ${q.active ? "" : "opacity-40"}`}>
                  <div className="flex flex-col">
                    <button className="px-2 leading-none" onClick={() => move(cat, i, -1)}>
                      ▲
                    </button>
                    <button className="px-2 leading-none" onClick={() => move(cat, i, 1)}>
                      ▼
                    </button>
                  </div>
                  <button className="min-w-0 flex-1 text-left" onClick={() => setEditing(toDraft(q))}>
                    <p className="truncate font-semibold">
                      {i + 1}. {q.shared.text}
                    </p>
                    <p className="text-xs text-fur">
                      {TYPE_LABEL[q.type]}
                      {q.partA ? " · delt A/B" : ""} · {q.points} p{q.timeLimitS ? ` · ${q.timeLimitS}s` : ""}
                    </p>
                  </button>
                  <button className="text-sm underline" onClick={() => toggle(q)}>
                    {q.active ? "Skjul" : "Vis"}
                  </button>
                  <button className="text-sm text-tartan underline" onClick={() => remove(q)}>
                    Slett
                  </button>
                </li>
              ))}
              {!qs.length && <li className="text-sm text-fur">Ingen spørsmål ennå.</li>}
            </ol>
          </div>
        );
      })}
    </section>
  );
}

const field = "w-full rounded-xl bg-night px-3 py-2 focus:outline-none focus:ring-2 focus:ring-gold";
const Label = ({ children }: { children: React.ReactNode }) => <span className="mb-1 block text-sm font-semibold text-fur">{children}</span>;

function Editor({ draft, onCancel, onSave }: { draft: Draft; onCancel: () => void; onSave: (d: Draft) => void }) {
  const [d, setD] = useState(draft);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const types = TYPES_BY_CATEGORY[d.category];
  const answers = d.type === "choice" || d.type === "text" || d.type === "number";

  return (
    <section className="card space-y-4 p-4">
      <h3 className="text-2xl font-black">{d.id ? "Rediger spørsmål" : "Nytt spørsmål"}</h3>
      <div className="grid grid-cols-2 gap-2">
        <label>
          <Label>Kategori</Label>
          <select className={field} value={d.category} onChange={(e) => setD({ ...d, category: e.target.value as Category, type: TYPES_BY_CATEGORY[e.target.value as Category][0] })}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {CATEGORY[c].emoji} {CATEGORY[c].name}
              </option>
            ))}
          </select>
        </label>
        <label>
          <Label>Type</Label>
          <select className={field} value={d.type} onChange={(e) => set("type", e.target.value as QuestionType)}>
            {types.map((t) => (
              <option key={t} value={t}>
                {TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="block">
        <Label>Spørsmål / oppgave (alle ser dette, også storskjermen)</Label>
        <textarea className={field} rows={2} value={d.text} onChange={(e) => set("text", e.target.value)} />
      </label>
      <label className="block">
        <Label>Bilde-URL (valgfritt)</Label>
        <input className={field} value={d.image} placeholder="https://…" onChange={(e) => set("image", e.target.value)} />
      </label>

      {d.type === "song" && (
        <label className="block">
          <Label>Hvordan spilles låta?</Label>
          <select className={field} value={d.songMode} onChange={(e) => set("songMode", e.target.value as Draft["songMode"])}>
            <option value="pass">Én mobil spiller, den andre svarer (A/B veksler automatisk)</option>
            <option value="each">Hver mobil får sin egen låt og svarer selv</option>
          </select>
        </label>
      )}
      {d.type === "songtext" && (
        <p className="rounded-lg bg-white/5 p-3 text-sm text-fur">
          Én mobil spiller låta, den andre skriver svaret (A/B veksler automatisk). Skriv kategorien i spørsmålet, f.eks. «Hvilket sted handler låta om?». Fasit per gruppe settes i 🎵 Musikk-fanen.
        </p>
      )}
      {d.type !== "song" && d.type !== "songtext" && (
        <label className="flex items-center gap-2 font-semibold">
          <input type="checkbox" checked={d.split} onChange={(e) => set("split", e.target.checked)} className="h-5 w-5" />
          Delt spørsmål: mobil A og B ser hver sin del
        </label>
      )}
      {d.split && (
        <div className="grid gap-2 sm:grid-cols-2">
          <label>
            <Label>Bare mobil A ser</Label>
            <textarea className={field} rows={3} value={d.partA} onChange={(e) => set("partA", e.target.value)} />
          </label>
          <label>
            <Label>Bare mobil B ser</Label>
            <textarea className={field} rows={3} value={d.partB} onChange={(e) => set("partB", e.target.value)} />
          </label>
        </div>
      )}

      {(d.type === "choice" || d.type === "text" || d.type === "number") && (
        <div className="grid grid-cols-2 gap-2">
          <label>
            <Label>Hvem sender svaret?</Label>
            <select className={field} value={d.answerSlot} onChange={(e) => set("answerSlot", e.target.value as Draft["answerSlot"])}>
              <option value="any">A eller B</option>
              <option value="solo">Alle, hver for seg (ingen lag)</option>
              <option value="A">Bare A</option>
              <option value="B">Bare B</option>
            </select>
          </label>
          {d.type === "choice" && d.split && (
            <label>
              <Label>Hvem ser alternativene?</Label>
              <select className={field} value={d.optionsHolder} onChange={(e) => set("optionsHolder", e.target.value as Draft["optionsHolder"])}>
                <option value="B">B</option>
                <option value="A">A</option>
                <option value="both">Begge</option>
                <option value="none">Den som svarer</option>
              </select>
            </label>
          )}
        </div>
      )}

      {d.type === "choice" && (
        <div className="space-y-2">
          <Label>Alternativer (kryss av riktig)</Label>
          {d.options.map((o, i) => (
            <div key={i} className="flex items-center gap-2">
              <input type="radio" name="correct" checked={d.correctIndex === i} onChange={() => set("correctIndex", i)} className="h-5 w-5" />
              <span className="w-5 text-fur">{String.fromCharCode(65 + i)}</span>
              <input className={field} value={o} onChange={(e) => set("options", d.options.map((x, j) => (j === i ? e.target.value : x)))} />
              {d.options.length > 2 && (
                <button
                  className="px-2 text-tartan"
                  onClick={() => setD({ ...d, options: d.options.filter((_, j) => j !== i), correctIndex: d.correctIndex >= i && d.correctIndex > 0 ? d.correctIndex - 1 : d.correctIndex })}
                >
                  ✕
                </button>
              )}
            </div>
          ))}
          {d.options.length < 6 && (
            <button className="text-sm underline" onClick={() => set("options", [...d.options, ""])}>
              ＋ alternativ
            </button>
          )}
        </div>
      )}
      {d.type === "text" && (
        <label className="flex items-center gap-2 font-semibold">
          <input type="checkbox" checked={d.vote} onChange={(e) => set("vote", e.target.checked)} className="h-5 w-5" />
          🗳️ Avstemning: ved fasit stemmer alle på de andre lagenes svar (fasit valgfri)
        </label>
      )}
      {(d.type === "song" || d.type === "songtext") && (
        <label className="block">
          <Label>Spill bare de første … sekundene av låta (tomt = hele utdraget, maks 30)</Label>
          <input className={field} inputMode="numeric" placeholder="30" value={d.clipS} onChange={(e) => set("clipS", e.target.value)} />
        </label>
      )}
      {(d.type === "text" || d.type === "number") && (
        <div className="grid grid-cols-2 gap-2">
          <label>
            <Label>Fasit</Label>
            <input className={field} inputMode={d.type === "number" ? "decimal" : "text"} value={d.correctValue} onChange={(e) => set("correctValue", e.target.value)} />
          </label>
          {d.type === "text" && (
            <label>
              <Label>Godta også (komma)</Label>
              <input className={field} value={d.aliases} onChange={(e) => set("aliases", e.target.value)} />
            </label>
          )}
        </div>
      )}
      <label className="block">
        <Label>{answers ? "Notat (vises ved fasit)" : "Notat til deg (vises ved fasit)"}</Label>
        <input className={field} value={d.note} onChange={(e) => set("note", e.target.value)} />
      </label>
      <div className="grid grid-cols-3 gap-2">
        <label>
          <Label>Poeng</Label>
          <input className={field} inputMode="decimal" value={d.points} onChange={(e) => set("points", e.target.value)} />
        </label>
        <label>
          <Label>Tidsgrense (s)</Label>
          <input className={field} inputMode="numeric" placeholder="ingen" value={d.timeLimitS} onChange={(e) => set("timeLimitS", e.target.value)} />
        </label>
        <label className="flex items-end gap-2 pb-2 font-semibold">
          <input type="checkbox" checked={d.active} onChange={(e) => set("active", e.target.checked)} className="h-5 w-5" /> Aktiv
        </label>
      </div>
      <div className="flex gap-2">
        <button className="btn btn-ghost flex-1" onClick={onCancel}>
          Avbryt
        </button>
        <button className="btn btn-primary flex-1" onClick={() => onSave(d)}>
          💾 Lagre
        </button>
      </div>
    </section>
  );
}
