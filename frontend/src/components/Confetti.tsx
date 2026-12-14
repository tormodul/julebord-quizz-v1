// Confetti on correct answers (ported from Countdown Julia, Christmas colours) [D-4, F-6]
import { useMemo } from "react";

const COLORS = ["#B3202A", "#E8C468", "#F7F4EE", "#4FBF7A", "#E3C9A4", "#D63B3B"];

export default function Confetti({ count = 110 }: { count?: number }) {
  const parts = useMemo(
    () =>
      Array.from({ length: count }, (_, i) => ({
        i,
        left: Math.random() * 100,
        color: COLORS[Math.floor(Math.random() * COLORS.length)],
        size: 5 + Math.random() * 6,
        duration: 2.2 + Math.random() * 2,
        delay: Math.random() * 0.8,
        drift: (Math.random() - 0.5) * 120,
        circle: Math.random() > 0.5,
      })),
    [count],
  );
  return (
    <div className="pointer-events-none fixed inset-0 z-40 overflow-hidden" aria-hidden>
      {parts.map((p) => (
        <span
          key={p.i}
          style={{
            position: "absolute",
            top: -14,
            left: `${p.left}%`,
            width: p.size,
            height: p.circle ? p.size : p.size * 1.6,
            background: p.color,
            borderRadius: p.circle ? "50%" : 2,
            animation: `confetti-fall ${p.duration}s ${p.delay}s ease-in forwards`,
            ["--drift" as string]: `${p.drift}px`,
          }}
        />
      ))}
    </div>
  );
}
