"use client";
import { useState } from "react";

export interface PerfPoint { t: string; vault: number; hold: number }

const W = 720, H = 240, PAD = { l: 8, r: 56, t: 14, b: 24 };
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" }) + " UTC";

/** Two indexed lines: a full-range position against simply holding the two tokens. Both start at 100. */
export function PerfChart({ points, names }: { points: PerfPoint[]; names: [string, string] }) {
  const [active, setActive] = useState<number | null>(null);
  if (points.length < 2) return <p className="t-empty">Not enough price history in this pool to compare yet.</p>;
  const all = points.flatMap((p) => [p.vault, p.hold]);
  let lo = Math.min(...all), hi = Math.max(...all);
  if (hi - lo < 0.2) { lo -= 0.1; hi += 0.1; }
  const pad = (hi - lo) * 0.1; lo -= pad; hi += pad;
  const iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b;
  const x = (i: number) => PAD.l + (i / (points.length - 1)) * iw;
  const y = (v: number) => PAD.t + ih - ((v - lo) / (hi - lo)) * ih;
  const line = (k: "vault" | "hold") => "M" + points.map((p, i) => `${x(i).toFixed(1)},${y(p[k]).toFixed(1)}`).join("L");
  const a = active === null ? null : points[active];
  const last = points[points.length - 1];
  const f = (v: number) => v.toFixed(2);
  const ticks = [lo + (hi - lo) * 0.1, (lo + hi) / 2, hi - (hi - lo) * 0.1];
  return (
    <figure className="t-chart">
      <div className="pc-legend"><span><i className="v" />{names[0]}</span><span><i className="h" />{names[1]}</span></div>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${names[0]} against ${names[1]}, both starting at 100, ${points.length} hourly points from ${when(points[0].t)} to ${when(last.t)}`}
        onPointerLeave={() => setActive(null)}
        onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); const i = Math.round((((e.clientX - r.left) / r.width) * W - PAD.l) / iw * (points.length - 1)); setActive(Math.max(0, Math.min(points.length - 1, i))); }}>
        {ticks.map((t) => (
          <g key={t}><line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="rgba(255,255,255,.08)" strokeWidth="1" /><text x={W - PAD.r + 8} y={y(t) + 4} fontSize="11" fill="#8A9AA5">{f(t)}</text></g>
        ))}
        <path d={line("vault")} fill="none" stroke="#00F5B8" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        <path d={line("hold")} fill="none" stroke="#F8FAFC" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" strokeDasharray="2 7" />
        {a && (
          <g pointerEvents="none">
            <line x1={x(active!)} x2={x(active!)} y1={PAD.t} y2={PAD.t + ih} stroke="rgba(255,255,255,.28)" strokeWidth="1" strokeDasharray="3 3" />
            <circle cx={x(active!)} cy={y(a.hold)} r="4.5" fill="#F8FAFC" stroke="#0B0F11" strokeWidth="2" />
            <circle cx={x(active!)} cy={y(a.vault)} r="4.5" fill="#00F5B8" stroke="#0B0F11" strokeWidth="2" />
          </g>
        )}
        <text x={PAD.l} y={H - 6} fontSize="11" fill="#8A9AA5">{when(points[0].t)}</text>
        <text x={W - PAD.r} y={H - 6} fontSize="11" fill="#8A9AA5" textAnchor="end">{when(last.t)}</text>
      </svg>
      <figcaption className="t-chart-tip" aria-live="polite">
        {a ? <>{names[0]} <strong>{f(a.vault)}</strong> · {names[1]} <strong>{f(a.hold)}</strong> · {when(a.t)}</> : <>Now: {names[0]} <strong>{f(last.vault)}</strong> · {names[1]} <strong>{f(last.hold)}</strong> · both started at 100</>}
      </figcaption>
    </figure>
  );
}
