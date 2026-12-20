"use client";
import { useId, useMemo, useState } from "react";

export interface ChartPoint {
  t: string; // ISO time
  v: number;
}

const W = 720;
const H = 220;
const PAD = { l: 8, r: 64, t: 12, b: 24 };

function niceTicks(min: number, max: number, count = 4): number[] {
  if (!(max > min)) return [min];
  const raw = (max - min) / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) out.push(v);
  return out;
}

const hourLabel = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "UTC" }) + " UTC";

/**
 * One series over hours: a line (price) or columns (volume). One colour, so no legend; the title
 * above the chart names what is plotted. Hover or focus shows the exact value.
 */
export function HourChart({ points, kind, format, label }: { points: ChartPoint[]; kind: "line" | "columns"; format: "usd" | "number"; label: string }) {
  const [active, setActive] = useState<number | null>(null);
  const gid = useId().replace(/:/g, "");
  const fmt = (v: number) => {
    const body =
      Math.abs(v) >= 10_000 ? new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(v)
      : v !== 0 && Math.abs(v) < 0.001 ? v.toPrecision(3)
      : new Intl.NumberFormat("en-US", { maximumFractionDigits: Math.abs(v) < 1 ? 5 : 2 }).format(v);
    return format === "usd" ? "$" + body : body;
  };
  const g = useMemo(() => {
    const vs = points.map((p) => p.v);
    let lo = kind === "columns" ? 0 : Math.min(...vs);
    let hi = Math.max(...vs);
    if (hi === lo) { hi = lo === 0 ? 1 : lo * 1.01; lo = kind === "columns" ? 0 : lo * 0.99; }
    const pad = kind === "line" ? (hi - lo) * 0.08 : 0;
    lo -= pad; hi += pad;
    const iw = W - PAD.l - PAD.r;
    const ih = H - PAD.t - PAD.b;
    const x = (i: number) => PAD.l + (points.length === 1 ? iw / 2 : (i / (points.length - 1)) * iw);
    const y = (v: number) => PAD.t + ih - ((v - lo) / (hi - lo)) * ih;
    return { lo, hi, iw, ih, x, y, ticks: niceTicks(lo, hi) };
  }, [points, kind]);

  if (points.length < 2) return <p className="t-empty">Not enough trading history to draw a chart yet.</p>;
  const band = g.iw / points.length;
  const barW = Math.max(1, Math.min(24, band - 2));
  const a = active === null ? null : points[active];
  const first = points[0].t;
  const last = points[points.length - 1].t;

  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = kind === "columns" ? Math.floor((px - PAD.l) / band) : Math.round(((px - PAD.l) / g.iw) * (points.length - 1));
    setActive(Math.max(0, Math.min(points.length - 1, i)));
  };

  return (
    <figure className="t-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}, ${points.length} hourly points from ${hourLabel(first)} to ${hourLabel(last)}`}
        onPointerLeave={() => setActive(null)} onPointerDown={move} onPointerMove={move}>
        <defs>
          <linearGradient id={`${gid}a`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#00F5B8" stopOpacity=".32" /><stop offset="1" stopColor="#00F5B8" stopOpacity="0" /></linearGradient>
          <linearGradient id={`${gid}b`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#00F5B8" /><stop offset="1" stopColor="#00F5B8" stopOpacity=".45" /></linearGradient>
        </defs>
        {g.ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={g.y(t)} y2={g.y(t)} stroke="rgba(255,255,255,.08)" strokeWidth="1" />
            <text x={W - PAD.r + 8} y={g.y(t) + 4} fontSize="11" fill="#8A9AA5">{fmt(t)}</text>
          </g>
        ))}
        {kind === "line" ? (
          <>
            <path d={`M${points.map((p, i) => `${g.x(i).toFixed(1)},${g.y(p.v).toFixed(1)}`).join("L")}L${g.x(points.length - 1).toFixed(1)},${PAD.t + g.ih}L${g.x(0).toFixed(1)},${PAD.t + g.ih}Z`} fill={`url(#${gid}a)`} className="t-chart-area" />
            <path d={`M${points.map((p, i) => `${g.x(i).toFixed(1)},${g.y(p.v).toFixed(1)}`).join("L")}`} fill="none" stroke="#00F5B8" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" pathLength={1} className="t-chart-line" />
          </>
        ) : (
          points.map((p, i) => {
            const cx = PAD.l + band * (i + 0.5);
            const top = g.y(p.v);
            const h = PAD.t + g.ih - top;
            const r = Math.min(4, barW / 2, h);
            return h <= 0 ? null : (
              <path key={p.t} fill={`url(#${gid}b)`} opacity={active === null || active === i ? 1 : 0.4} className="t-chart-bar" style={{ "--i": i / points.length } as React.CSSProperties}
                d={`M${cx - barW / 2},${PAD.t + g.ih}V${top + r}Q${cx - barW / 2},${top} ${cx - barW / 2 + r},${top}H${cx + barW / 2 - r}Q${cx + barW / 2},${top} ${cx + barW / 2},${top + r}V${PAD.t + g.ih}Z`} />
            );
          })
        )}
        {a && (() => {
          const cx = kind === "line" ? g.x(active!) : PAD.l + band * (active! + 0.5);
          const cy = g.y(a.v);
          const text = fmt(a.v);
          const tw = text.length * 7.2 + 16;
          const tx = Math.max(PAD.l, Math.min(W - PAD.r - tw, cx - tw / 2));
          const ty = Math.max(2, cy - 34);
          return (
            <g pointerEvents="none">
              <line x1={cx} x2={cx} y1={PAD.t} y2={PAD.t + g.ih} stroke="rgba(255,255,255,.28)" strokeWidth="1" strokeDasharray="3 3" />
              {kind === "line" && <><circle cx={cx} cy={cy} r="9" fill="#00F5B8" opacity=".18" /><circle cx={cx} cy={cy} r="5" fill="#00F5B8" stroke="#06131A" strokeWidth="2" /></>}
              <rect x={tx} y={ty} width={tw} height="22" rx="7" fill="#0C1F27" stroke="rgba(255,255,255,.16)" />
              <text x={tx + tw / 2} y={ty + 15} fontSize="12" fontWeight="700" fill="#F8FAFC" textAnchor="middle">{text}</text>
            </g>
          );
        })()}
        <text x={PAD.l} y={H - 6} fontSize="11" fill="#8A9AA5">{hourLabel(first)}</text>
        <text x={W - PAD.r} y={H - 6} fontSize="11" fill="#8A9AA5" textAnchor="end">{hourLabel(last)}</text>
      </svg>
      <figcaption className="t-chart-tip" aria-live="polite">
        {a ? <><strong>{fmt(a.v)}</strong> · {hourLabel(a.t)}</> : <>Latest <strong>{fmt(points[points.length - 1].v)}</strong> · hover for hourly values</>}
      </figcaption>
    </figure>
  );
}
