// Countdown to the event (ported from Countdown Julia) [L-2, L-3, T-8]
import { useEffect, useState } from "react";
import { now } from "../api";
import { EVENT_START_UTC, t } from "../copy";

function left() {
  const diff = EVENT_START_UTC - now();
  if (diff <= 0) return null;
  const s = Math.floor(diff / 1000);
  return [Math.floor(s / 86400), Math.floor((s % 86400) / 3600), Math.floor((s % 3600) / 60), s % 60];
}

export default function Countdown() {
  const [parts, setParts] = useState(left);
  useEffect(() => {
    const id = setInterval(() => setParts(left()), 1000);
    return () => clearInterval(id);
  }, []);
  if (!parts) return <p className="pop font-display text-4xl font-black text-gold drop-shadow-lg">{t.itsTime}</p>;
  return (
    <div className="flex items-end justify-center gap-3 sm:gap-6" aria-label="Nedtelling til julebordet">
      {parts.map((v, i) => (
        <div key={i} className="text-center">
          <div className="font-display text-5xl font-black tabular-nums drop-shadow-[0_2px_8px_rgb(0_0_0/0.6)] sm:text-7xl" style={{ minWidth: "2ch" }}>
            {String(v).padStart(2, "0")}
          </div>
          <div className="text-xs font-semibold uppercase tracking-widest text-fur/80">{t.units[i]}</div>
        </div>
      ))}
    </div>
  );
}
