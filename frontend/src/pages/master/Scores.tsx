// Scores tab: totals, bonus/penalty per player, poll speed [SC-4, SC-6, §8]
import type { MasterCtx } from "./Master";

export default function Scores({ ctx }: { ctx: MasterCtx }) {
  const { data: d, code } = ctx;
  const adjust = (playerId: string, points: number) => {
    const note = points > 0 ? "bonus" : "straff";
    return ctx.call("POST", `/master/s/${code}/adjust`, { playerId, points, note });
  };
  return (
    <section className="space-y-4">
      <ol className="space-y-2">
        {d.leaderboard.map((e) => (
          <li key={e.id} className="card flex items-center gap-2 p-3">
            <span className="w-8 text-right tabular-nums text-fur">{e.rank}.</span>
            <span className="flex-1 font-semibold">
              {e.isBot ? "🤖 " : ""}
              {e.name}
            </span>
            <b className="w-12 text-right font-display text-xl tabular-nums">{e.points}</b>
            <button className="btn btn-ghost min-h-10 px-3 py-1 text-base" onClick={() => adjust(e.id, 1)}>
              +1
            </button>
            <button className="btn btn-ghost min-h-10 px-3 py-1 text-base" onClick={() => adjust(e.id, -1)}>
              −1
            </button>
            <button
              className="btn btn-ghost min-h-10 px-3 py-1 text-base"
              onClick={() => {
                const v = prompt(`Bonus/straff for ${e.name} (f.eks. 2 eller -1):`);
                const n = Number((v ?? "").replace(",", "."));
                if (v && n) adjust(e.id, n);
              }}
            >
              …
            </button>
          </li>
        ))}
      </ol>
      <div className="card flex flex-wrap items-center gap-2 p-3 text-sm">
        <span className="text-fur">Oppdatering hos spillerne: {d.session.pollMs / 1000}s</span>
        {[2000, 3000, 5000].map((ms) => (
          <button key={ms} className="rounded-full bg-white/10 px-3 py-1" onClick={() => ctx.call("POST", `/master/s/${code}/action`, { action: "poll", ms })}>
            {ms / 1000}s
          </button>
        ))}
        <span className="text-xs text-snow/40">(sett 3s hvis det er over 15 spillere)</span>
      </div>
    </section>
  );
}
