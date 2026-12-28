// HyperCore (Hyperliquid) state read through Elysium's EL1Read precompiles.
// TESTNET ONLY: the precompiles are in alpha on Elysium testnet (chain 99801) and are not on mainnet yet.
// Every read here is a plain eth_call near the chain head, which needs no access list and no contract of ours.
import { createPublicClient, decodeAbiParameters, defineChain, encodeAbiParameters, encodeFunctionData, http, parseAbi, type Hex } from "viem";

export const TESTNET_CHAIN_ID = 99801;
const RPC = (process.env.ELYSIUM_TESTNET_RPC_URL ?? "https://testnet-rpc.elysium.kinetiq.xyz").trim();
const chain = defineChain({ id: TESTNET_CHAIN_ID, name: "Elysium Testnet", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: { default: { http: [RPC] } } });
const client = createPublicClient({ chain, transport: http(RPC, { timeout: 12_000, retryCount: 2, retryDelay: 250 }) });
/** The same testnet client, for the precompile explorer. */
export const labClient = client;

const pre = (n: number) => ("0x" + n.toString(16).padStart(40, "0")) as Hex;
export const PRECOMPILE = {
  CORE: pre(0xe15), MARK_PX: pre(0x806), ORACLE_PX: pre(0x807), PERP_ASSET_INFO: pre(0x80a), BBO: pre(0x80e), DISPATCHER: pre(0x8ef),
} as const;

const coreAbi = parseAbi([
  "function status() view returns (uint8 status, uint8 reason, uint64 since, uint64 coreHeight, uint64 coreTimeMs, uint64 blocksSincePin, uint64 coreAgeMs, uint64 epoch)",
  "function coreBlock(uint64 pinsAgo) view returns (uint64 height, uint64 timestampMs, uint64 pinnedAt, uint64 pinnedBlock, uint64 epoch)",
]);
const dispatcherAbi = parseAbi([
  "function at(address read, uint64 height, bytes input) view returns (bytes answer)",
  "function fundingRate(uint32 perp) view returns ((int64 rate, uint64 timeMs, uint64 height) latest)",
]);

const u32 = (v: number) => encodeAbiParameters([{ type: "uint32" }], [v]);
/** A precompile takes raw ABI input with no selector. */
async function raw(to: Hex, data: Hex): Promise<Hex> {
  const r = await client.call({ to, data });
  if (!r.data || r.data === "0x") throw new Error("empty answer");
  return r.data;
}
const soft = async <T>(p: Promise<T>): Promise<T | null> => { try { return await p; } catch { return null; } };
/** Runs jobs a few at a time: the public testnet RPC drops bursts. */
async function pooled<T>(jobs: (() => Promise<T>)[], width = 4): Promise<T[]> {
  const out: T[] = new Array(jobs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, jobs.length) }, async () => {
    while (next < jobs.length) { const i = next++; out[i] = await jobs[i](); }
  }));
  return out;
}

export interface CoreStatus { live: boolean; status: number; coreHeight: number; coreTimeMs: number; coreAgeMs: number; epoch: number }
export async function coreStatus(): Promise<CoreStatus> {
  const s = await client.readContract({ address: PRECOMPILE.CORE, abi: coreAbi, functionName: "status" });
  return { live: s[0] === 0, status: s[0], coreHeight: Number(s[3]), coreTimeMs: Number(s[4]), coreAgeMs: Number(s[6]), epoch: Number(s[7]) };
}

export interface PerpQuote {
  perp: number; name: string; szDecimals: number; maxLeverage: number;
  mark: number | null; oracle: number | null; bid: number | null; ask: number | null;
  /** Hourly funding rate as a fraction (positive: longs pay shorts); null when no payment is in the window. */
  fundingHourly: number | null; fundingTimeMs: number | null;
}

/** Perp prices are integers at 10^(6 - szDecimals). */
const px = (v: bigint, szDecimals: number) => Number(v) / 10 ** (6 - szDecimals);

export async function perpQuote(perp: number): Promise<PerpQuote | null> {
  const info = await soft(raw(PRECOMPILE.PERP_ASSET_INFO, u32(perp)));
  if (!info) return null;
  const [meta] = decodeAbiParameters([{ type: "tuple", components: [{ type: "string" }, { type: "uint32" }, { type: "int8" }, { type: "uint8" }, { type: "bool" }] }], info) as unknown as [[string, number, number, number, boolean]];
  const szDecimals = Number(meta[2]);
  const mark = await soft(raw(PRECOMPILE.MARK_PX, u32(perp)));
  const oracle = await soft(raw(PRECOMPILE.ORACLE_PX, u32(perp)));
  const bbo = await soft(raw(PRECOMPILE.BBO, u32(perp)));
  const funding = await soft(client.readContract({ address: PRECOMPILE.DISPATCHER, abi: dispatcherAbi, functionName: "fundingRate", args: [perp] }));
  const two = bbo ? (decodeAbiParameters([{ type: "uint64" }, { type: "uint64" }], bbo) as [bigint, bigint]) : null;
  const paid = funding && funding.height !== 0n;
  return {
    perp, name: meta[0], szDecimals, maxLeverage: Number(meta[3]),
    mark: mark ? px(BigInt(mark), szDecimals) : null,
    oracle: oracle ? px(BigInt(oracle), szDecimals) : null,
    bid: two && two[0] > 0n ? px(two[0], szDecimals) : null,
    ask: two && two[1] > 0n ? px(two[1], szDecimals) : null,
    fundingHourly: paid ? Number(funding.rate) / 1e10 : null,
    fundingTimeMs: paid ? Number(funding.timeMs) : null,
  };
}

export async function perpQuotes(perps: number[]): Promise<PerpQuote[]> {
  return (await pooled(perps.map((p) => () => perpQuote(p)), 2)).filter(Boolean) as PerpQuote[];
}

/** Realised volatility of hourly closes over the last 7 days, as the standard deviation of hourly log returns. */
export interface Volatility { hours: number; hourly: number; last: number }
// A contract can read live prices on chain, but the testnet RPC serves past heights only a few seconds back, so the
// hourly history comes from Hyperliquid's public info API. Same exchange, same market; off chain.
const INFO = (process.env.HYPERLIQUID_TESTNET_INFO_URL ?? "https://api.hyperliquid-testnet.xyz/info").trim();
export async function hourlyVolatility(coin: string): Promise<Volatility | null> {
  try {
    const end = Date.now();
    const res = await fetch(INFO, {
      method: "POST", headers: { "content-type": "application/json" }, signal: AbortSignal.timeout(10_000), cache: "no-store",
      body: JSON.stringify({ type: "candleSnapshot", req: { coin, interval: "1h", startTime: end - 7 * 86_400_000, endTime: end } }),
    });
    if (!res.ok) return null;
    const closes = ((await res.json()) as { c: string }[]).map((k) => Number(k.c)).filter((v) => v > 0);
    if (closes.length < 12) return null;
    const r = closes.slice(1).map((c, i) => Math.log(c / closes[i]));
    const mean = r.reduce((a, b) => a + b, 0) / r.length;
    const hourly = Math.sqrt(r.reduce((a, b) => a + (b - mean) ** 2, 0) / (r.length - 1));
    return { hours: closes.length, hourly, last: closes[closes.length - 1] };
  } catch { return null; }
}

/** Half-width of a range that would have held the price with about `sigmas` standard deviations over `hours`. */
export const rangeWidth = (hourlyVol: number, hours: number, sigmas: number) => Math.exp(sigmas * hourlyVol * Math.sqrt(hours)) - 1;

export interface Signal { level: "info" | "watch"; title: string; detail: string }
const pct = (v: number) => (v * 100).toLocaleString("en-US", { maximumFractionDigits: 2 }) + "%";
export function signalsFor(q: PerpQuote, poolPrice?: number | null): Signal[] {
  const out: Signal[] = [];
  if (q.mark && q.oracle) {
    const gap = q.mark / q.oracle - 1;
    if (Math.abs(gap) >= 0.005) out.push({ level: "watch", title: `${q.name}: mark is ${pct(Math.abs(gap))} ${gap > 0 ? "above" : "below"} the oracle`, detail: "The perp is trading away from its oracle price." });
  }
  if (q.bid && q.ask) {
    const spread = q.ask / q.bid - 1;
    if (spread >= 0.002) out.push({ level: "info", title: `${q.name}: order book spread is ${pct(spread)}`, detail: "A hedge placed now would cross a wide spread." });
  } else out.push({ level: "info", title: `${q.name}: one side of the order book is empty`, detail: "No two-sided quote to hedge against right now." });
  if (q.fundingHourly !== null && Math.abs(q.fundingHourly) * 24 * 365 >= 0.3) {
    out.push({ level: "watch", title: `${q.name}: funding runs at ${pct(q.fundingHourly * 24 * 365)} a year`, detail: q.fundingHourly > 0 ? "Shorts are paid to hold; a hedge earns funding." : "Shorts pay to hold; a hedge costs funding." });
  }
  if (poolPrice && q.mark) {
    const gap = poolPrice / q.mark - 1;
    if (Math.abs(gap) >= 0.01) out.push({ level: "watch", title: `${q.name}: pool price is ${pct(Math.abs(gap))} ${gap > 0 ? "above" : "below"} the HyperCore mark`, detail: "Pool and order book disagree by more than 1%." });
  }
  return out;
}
