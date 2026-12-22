export const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";
export const EXPLORER = "https://elysium.kinetiq.xyz/explorer";
/** Tokens whose price does not depend on the pool being shown. Lowercase. */
export const REFERENCE_TOKENS = new Set([
  ZERO_ADDRESS,
  "0xba876237b0f021a6c6d852d6c26e107997cc5e81", // WHYPE
  "0xb47c4c8f73f009cc0c0d3f92b388d13e293f0b65", // USDC
]);

export const short = (hex: string, head = 6, tail = 4) =>
  hex.length > head + tail + 2 ? `${hex.slice(0, head)}…${hex.slice(-tail)}` : hex;

/** $1,284 · $12.9K · $4.2M. Null and non-finite values show as a dash. */
export function usd(v: number | string | null | undefined, opts: { compact?: boolean } = {}): string {
  if (v === null || v === undefined) return "–";
  const n = typeof v === "string" ? Number(v) : v;
  if (!Number.isFinite(n)) return "–";
  if (opts.compact !== false && Math.abs(n) >= 10_000) {
    return "$" + new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(n);
  }
  if (n !== 0 && Math.abs(n) < 0.01) return "$" + n.toPrecision(4).replace(/\.?0+$/, "").replace(/e-(\d+)$/, "e-$1");
  return "$" + new Intl.NumberFormat("en-US", { maximumFractionDigits: Math.abs(n) < 10 ? 4 : 2 }).format(n);
}

export function num(v: number | string | null | undefined, digits = 2): string {
  if (v === null || v === undefined) return "–";
  const n = typeof v === "string" ? Number(v) : v;
  if (!Number.isFinite(n)) return "–";
  if (Math.abs(n) >= 10_000) return new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(n);
  if (n !== 0 && Math.abs(n) < 0.001) return n.toPrecision(4);
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: Math.abs(n) < 1 ? 6 : digits }).format(n);
}

/** Raw integer token amount (as a decimal string) to a display number. Display only: loses precision. */
export function fromRaw(raw: string | null | undefined, decimals: number | null): number | null {
  if (raw === null || raw === undefined || decimals === null) return null;
  return Number(raw) / 10 ** decimals;
}

/** Pool fee for display. 0x800000 marks a fee the hook sets per swap. */
export function feeLabel(fee: number): string {
  if (fee === 0x800000) return "Dynamic";
  return (fee / 10_000).toLocaleString("en-US", { maximumFractionDigits: 4 }) + "%";
}

/** Price of token0 in token1 at a tick, adjusted for decimals. */
export function priceAtTick(tick: number, decimals0: number | null, decimals1: number | null): number | null {
  if (decimals0 === null || decimals1 === null) return null;
  return 1.0001 ** tick * 10 ** (decimals0 - decimals1);
}

export function ago(date: Date | string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - new Date(date).getTime()) / 1000));
  if (s < 90) return `${s}s ago`;
  if (s < 5400) return `${Math.round(s / 60)}m ago`;
  if (s < 129_600) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86_400)}d ago`;
}

/** A yearly rate as text, e.g. 0.382 -> "38.2%". */
export function apr(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return "–";
  const p = v * 100;
  return p >= 10_000 ? ">9,999%" : `${p.toLocaleString("en-US", { maximumFractionDigits: p >= 100 ? 0 : p >= 10 ? 1 : 2 })}%`;
}
