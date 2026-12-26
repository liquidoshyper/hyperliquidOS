"use client";
import { useEffect, useState } from "react";

export interface LiquidityBar {
  from: number;
  to: number;
  value: number;
  current: boolean;
}

const W = 720, H = 220, PAD = { l: 8, r: 64, t: 14, b: 24 };
const compact = (v: number) =>
  Math.abs(v) >= 10_000 ? new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(v)
  : v !== 0 && Math.abs(v) < 0.001 ? v.toPrecision(3)
  : new Intl.NumberFormat("en-US", { maximumFractionDigits: Math.abs(v) < 1 ? 5 : 2 }).format(v);

/** Liquidity by price band. One series; the band holding the current price is outlined and labelled. */
export function LiquidityChart({ bars, usd, unit }: { bars: LiquidityBar[]; usd: boolean; unit: string }) {
  const [active, setActive] = useState<number | null>(null);
  const [range, setRange] = useState<{ min: number; max: number } | null>(null);
  useEffect(() => {
    const on = (e: Event) => setRange((e as CustomEvent).detail ?? null);
    window.addEventListener("hylq:range", on);
    return () => window.removeEventListener("hylq:range", on);
  }, []);
  // Bands inside the range chosen in the add-liquidity card stay bright; the rest step back.
  const inside = (b: LiquidityBar) => !range || (Math.max(b.from, b.to) > range.min && Math.min(b.from, b.to) < range.max);
  const max = Math.max(...bars.map((b) => b.value), 0);
  if (!bars.length || max <= 0) return <p className="t-empty">No open liquidity near the current price.</p>;
  const iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b, band = iw / bars.length, bw = Math.max(1, band - 2);
  const fmt = (v: number) => (usd ? "$" : "") + compact(v);
  const cur = bars.findIndex((b) => b.current);
  const a = active === null ? null : bars[active];
  return (
    <figure className="t-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Liquidity by price band, ${bars.length} bands from ${compact(bars[0].from)} to ${compact(bars[bars.length - 1].to)} ${unit}`}
        onPointerLeave={() => setActive(null)}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          const i = Math.floor((((e.clientX - r.left) / r.width) * W - PAD.l) / band);
          setActive(Math.max(0, Math.min(bars.length - 1, i)));
        }}>
        {[0, 0.5, 1].map((k) => (
          <g key={k}>
            <line x1={PAD.l} x2={W - PAD.r} y1={PAD.t + ih * (1 - k)} y2={PAD.t + ih * (1 - k)} stroke="rgba(255,255,255,.08)" strokeWidth="1" />
            <text x={W - PAD.r + 8} y={PAD.t + ih * (1 - k) + 4} fontSize="11" fill="#8A9AA5">{fmt(max * k)}</text>
          </g>
        ))}
        {bars.map((b, i) => {
          const h = (b.value / max) * ih;
          if (h <= 0) return null;
          const x = PAD.l + band * i + (band - bw) / 2, top = PAD.t + ih - h, r = Math.min(3, bw / 2, h);
          return <path key={i} fill="#00F5B8" className="t-chart-bar" style={{ "--i": i / bars.length } as React.CSSProperties} opacity={active === null ? (range ? (inside(b) ? 0.95 : 0.22) : b.current ? 1 : 0.55) : active === i ? 1 : 0.35}
            d={`M${x},${PAD.t + ih}V${top + r}Q${x},${top} ${x + r},${top}H${x + bw - r}Q${x + bw},${top} ${x + bw},${top + r}V${PAD.t + ih}Z`} />;
        })}
        {cur >= 0 && (
          <>
            <line x1={PAD.l + band * (cur + 0.5)} x2={PAD.l + band * (cur + 0.5)} y1={PAD.t - 4} y2={PAD.t + ih} stroke="#F8FAFC" strokeWidth="1.5" strokeDasharray="6 4" />
            <text x={Math.min(W - PAD.r - 4, Math.max(PAD.l + 44, PAD.l + band * (cur + 0.5)))} y={PAD.t - 2} fontSize="11" fill="#CBD5DD" textAnchor="middle">Current price</text>
          </>
        )}
        <text x={PAD.l} y={H - 6} fontSize="11" fill="#8A9AA5">{compact(bars[0].from)}</text>
        <text x={W - PAD.r} y={H - 6} fontSize="11" fill="#8A9AA5" textAnchor="end">{compact(bars[bars.length - 1].to)} {unit}</text>
      </svg>
      <figcaption className="t-chart-tip" aria-live="polite">
        {a ? <><strong>{fmt(a.value)}</strong> · between {compact(a.from)} and {compact(a.to)} {unit}</> : range ? <>Bright bands sit inside your range, {compact(range.min)} to {compact(range.max)}</> : <>Hover a band for its price range and value</>}
      </figcaption>
    </figure>
  );
}
