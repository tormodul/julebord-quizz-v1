// 🧪 Test tab, only outside LIVE [T-4, T-7]
import type { MasterCtx } from "./Master";

export default function TestTools({ ctx }: { ctx: MasterCtx }) {
  const { code, data: d } = ctx;
  const bots = d.players.filter((p) => p.isBot).length;
  return (
    <section className="space-y-3">
      <p className="text-fur">Bare i TEST/lokalt. {bots} bot(er) i quizen.</p>
      <button className="btn btn-ghost w-full" onClick={() => ctx.call("POST", `/master/s/${code}/bots`, { n: 6 })}>
        🤖 + 6 bots
      </button>
      <button className="btn btn-ghost w-full" disabled={d.session.phase !== "open"} onClick={() => ctx.call("POST", `/master/s/${code}/bots/answer`)}>
        🤖 Bots svarer nå (grupper med bare bots)
      </button>
      <button className="btn btn-ghost w-full" onClick={() => confirm("Nullstille quizen til lobbyen? Svar, grupper og poeng slettes. Spillerne blir.") && ctx.call("POST", `/master/s/${code}/reset`)}>
        ♻️ Nullstill quizen
      </button>
    </section>
  );
}
