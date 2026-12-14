// Groups tab: reshuffle, move players, set the order (= slots A/B/C), solo [GR-2, GR-7]
import { useEffect, useState } from "react";
import type { MasterCtx } from "./Master";

export default function Groups({ ctx }: { ctx: MasterCtx }) {
  const { data: d, code } = ctx;
  const fromServer = () => d.groups.map((g) => g.members.map((m) => m.id));
  const [draft, setDraft] = useState<string[][]>(fromServer);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    if (!dirty) setDraft(fromServer());
  }, [JSON.stringify(d.groups)]); // eslint-disable-line react-hooks/exhaustive-deps

  if (d.session.status === "lobby") return <p className="text-fur">Gruppene lages når du starter quizen.</p>;

  const name = (id: string) => d.players.find((p) => p.id === id)?.name ?? "?";
  const grouped = new Set(draft.flat());
  const loose = d.players.filter((p) => !grouped.has(p.id));
  const edit = (fn: (g: string[][]) => string[][]) => {
    setDraft((g) => fn(g.map((x) => [...x])).filter((x) => x.length));
    setDirty(true);
  };
  const moveTo = (id: string, target: number) =>
    edit((g) => {
      g = g.map((x) => x.filter((p) => p !== id));
      if (target >= g.length) g.push([id]);
      else g[target].push(id);
      return g;
    });
  const up = (gi: number, i: number) =>
    edit((g) => {
      if (i > 0) [g[gi][i - 1], g[gi][i]] = [g[gi][i], g[gi][i - 1]];
      return g;
    });
  const invalid = draft.some((g) => g.length > 3);

  async function save() {
    await ctx.call("POST", `/master/s/${code}/groups`, { groups: draft });
    setDirty(false);
  }

  return (
    <section className="space-y-3">
      <div className="flex gap-2">
        <button className="btn btn-ghost flex-1 text-base" onClick={() => confirm("Lage helt nye grupper for denne runden?") && ctx.call("POST", `/master/s/${code}/groups`, { action: "shuffle" }).then(() => setDirty(false))}>
          🔀 Stokk om
        </button>
        {dirty && (
          <>
            <button className="btn btn-ghost text-base" onClick={() => (setDraft(fromServer()), setDirty(false))}>
              Angre
            </button>
            <button disabled={invalid} className="btn btn-primary flex-1 text-base" onClick={save}>
              💾 Lagre
            </button>
          </>
        )}
      </div>
      {invalid && <p className="text-tartan">Maks 3 per gruppe.</p>}
      <p className="text-xs text-snow/40">Rekkefølgen i gruppa bestemmer rollen: 1 = A, 2 = B, 3 = C. Alene = solo (ser begge delene).</p>
      <div className="grid gap-2 sm:grid-cols-2">
        {draft.map((g, gi) => (
          <div key={gi} className="card space-y-2 p-3">
            <p className="text-sm text-fur">Gruppe {gi + 1}</p>
            {g.map((id, i) => (
              <div key={id} className="flex items-center gap-2">
                <span className="w-8 rounded bg-gold text-center font-bold text-night">{g.length === 1 ? "★" : "ABC"[i]}</span>
                <span className="flex-1 font-semibold">{name(id)}</span>
                {i > 0 && (
                  <button className="rounded bg-white/10 px-2" onClick={() => up(gi, i)} title="Flytt opp (bytt rolle)">
                    ↑
                  </button>
                )}
                <select className="rounded bg-night px-1 py-1 text-sm" value={gi} onChange={(e) => moveTo(id, Number(e.target.value))}>
                  {draft.map((_, t) => (
                    <option key={t} value={t}>
                      G{t + 1}
                    </option>
                  ))}
                  <option value={draft.length}>Ny gruppe</option>
                </select>
              </div>
            ))}
          </div>
        ))}
      </div>
      {loose.length > 0 && (
        <div className="card p-3">
          <p className="mb-2 text-sm text-fur">Uten gruppe (kom inn sent?):</p>
          {loose.map((p) => (
            <div key={p.id} className="flex items-center gap-2">
              <span className="flex-1">{p.name}</span>
              <select className="rounded bg-night px-1 py-1 text-sm" defaultValue="" onChange={(e) => e.target.value !== "" && moveTo(p.id, Number(e.target.value))}>
                <option value="">Legg til i…</option>
                {draft.map((_, t) => (
                  <option key={t} value={t}>
                    G{t + 1}
                  </option>
                ))}
                <option value={draft.length}>Ny gruppe</option>
              </select>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
