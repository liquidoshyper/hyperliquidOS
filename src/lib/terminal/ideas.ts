// Five precompile experiments, run as one-call simulations against live Elysium TESTNET state.
// Each run deploys the compiled contract inside a single eth_call (state override), calls it, and reads the answer.
// Nothing is deployed and nothing is sent: the chain forgets the call as soon as it returns.
import "server-only";
import { decodeFunctionResult, encodeDeployData, encodeFunctionData, getAddress, parseEther, type Abi, type Hex } from "viem";
import artifact from "./ideas-artifact.json";
import { labClient } from "./hypercore";
import { EX } from "./precompiles";

const ZERO = "0x0000000000000000000000000000000000000000" as Hex;
const SIM = "0x00000000000000000000000000000000005151aa" as Hex;
const made = (n: number) => getAddress("0x" + "51".repeat(19) + n.toString(16).padStart(2, "0")) as Hex;
const HYPE_PERP = 135;
/** A real depositor of Hyperliquid's testnet HLP vault, used as the stand-in HyperCore account for the vault token. */
export const HLP_DEPOSITOR = "0xb4d7d9bca2d325c098d8e51efca48d648ad44c34" as Hex;

const sim = artifact.sim as { abi: Abi; runtime: Hex };
const token = artifact.token as { abi: Abi; bytecode: Hex };
const idea = (n: keyof typeof artifact.ideas) => artifact.ideas[n] as { abi: Abi; bytecode: Hex };

interface Step { t?: number; abi: Abi; fn: string; args?: unknown[]; value?: bigint; via?: Hex }
type StepResult = { ok: true; value: unknown } | { ok: false };

async function run(inits: Hex[], steps: Step[], actors: Hex[] = []): Promise<StepResult[] | null> {
  const calls = steps.map((s) => ({ target: BigInt(s.t ?? 0), toAddr: ZERO, via: s.via ?? ZERO, value: s.value ?? 0n, data: encodeFunctionData({ abi: s.abi, functionName: s.fn, args: s.args ?? [] }) }));
  const data = encodeFunctionData({ abi: sim.abi, functionName: "run", args: [inits, calls] });
  try {
    const res = await labClient.call({
      to: SIM, data, gas: 60_000_000n,
      stateOverride: [{ address: SIM, code: sim.runtime, balance: parseEther("100") }, ...actors.map((a) => ({ address: a, code: artifact.actor.runtime as Hex, balance: parseEther("10") }))],
    });
    if (!res.data) return null;
    const [, oks, outs] = decodeFunctionResult({ abi: sim.abi, functionName: "run", data: res.data }) as [Hex[], boolean[], Hex[]];
    return steps.map((s, i) => {
      if (!oks[i]) return { ok: false };
      try { return { ok: true, value: outs[i] === "0x" ? null : decodeFunctionResult({ abi: s.abi, functionName: s.fn, data: outs[i] }) }; } catch { return { ok: true, value: null }; }
    });
  } catch { return null; }
}
const val = <T,>(r: StepResult | undefined): T | null => (r && r.ok ? (r.value as T) : null);
const f = (v: bigint | number | undefined | null, scale: number) => (v === undefined || v === null ? null : Number(v) / scale);

export interface DollarResult { collateral: number; oracle: number | null; minted: number | null; short: number | null; netDelta: number | null; backingPct: number | null; coreHeight: number | null; redeemOk: boolean }
async function dollar(): Promise<DollarResult | null> {
  const A = idea("HylqSyntheticDollar");
  const r = await run([token.bytecode, encodeDeployData({ abi: A.abi, bytecode: A.bytecode, args: [SIM, made(0), HYPE_PERP, 1, ZERO] })], [
    { t: 0, abi: token.abi, fn: "mint", args: [SIM, parseEther("100")] },
    { t: 1, abi: A.abi, fn: "linkExistingCoreAccount", args: [1, EX.user] },
    { t: 1, abi: A.abi, fn: "mint", args: [SIM, parseEther("100")] },
    { t: 1, abi: A.abi, fn: "backing" },
    { t: 1, abi: A.abi, fn: "redeem", args: [parseEther("10")] },
  ]);
  if (!r) return null;
  const b = val<Record<string, bigint>>(r[3]);
  return { collateral: 100, oracle: f(b?.oraclePx1e8, 1e8), minted: f(val<bigint>(r[2]), 1e18), short: f(b?.short1e8, 1e8), netDelta: f(b?.netDeltaHype1e8, 1e8), backingPct: f(b?.backingBps, 100), coreHeight: f(b?.coreHeight, 1), redeemOk: r[4].ok };
}

export interface DepthResult { exposure: number; fillable: number | null; avg: number | null; worst: number | null; best: number | null; levels: number | null }
async function hedgedLp(): Promise<DepthResult | null> {
  const A = idea("HylqAutoHedgedLP");
  const size = 500n * 10n ** 8n;
  const r = await run([encodeDeployData({ abi: A.abi, bytecode: A.bytecode, args: [SIM, HYPE_PERP, 1, ZERO] })], [
    { abi: A.abi, fn: "linkExistingCoreAccount", args: [1, EX.user] },
    { abi: A.abi, fn: "setExposure", args: [EX.user, size] },
    { abi: A.abi, fn: "depthQuote", args: [size, false, 100] },
  ]);
  if (!r) return null;
  const q = val<Record<string, bigint | number>>(r[2]);
  return { exposure: 500, fillable: f(q?.fillable1e8 as bigint, 1e8), avg: f(q?.avgPx1e8 as bigint, 1e8), worst: f(q?.worstPx1e8 as bigint, 1e8), best: f(q?.bestPx1e8 as bigint, 1e8), levels: q ? Number(q.levelsUsed) : null };
}

export interface NavResult { vaultEquity: number | null; perps: number | null; spot: number | null; total: number | null; lockedUntilMs: number | null; coreHeight: number | null }
async function hlp(): Promise<NavResult | null> {
  const A = idea("HylqHLPToken");
  const r = await run([token.bytecode, encodeDeployData({ abi: A.abi, bytecode: A.bytecode, args: [SIM, made(0), EX.vault, 1, ZERO] })], [
    { t: 1, abi: A.abi, fn: "linkExistingCoreAccount", args: [1, HLP_DEPOSITOR] },
    { t: 1, abi: A.abi, fn: "nav" },
  ]);
  if (!r) return null;
  const n = val<Record<string, bigint>>(r[1]);
  if (!n) return null;
  return { vaultEquity: f(n.vaultEquity1e6, 1e6), perps: f(n.corePerpUsdc1e6, 1e6), spot: f(n.coreSpotUsdc1e6, 1e6), total: f(n.total1e6, 1e6), lockedUntilMs: f(n.lockedUntilMs, 1), coreHeight: f(n.coreHeight, 1) };
}

export interface MakerRow { coin: string; mid: number | null; bids: number | null; asks: number | null; scored: number | null; seen: number; inBand: number }
async function makers(): Promise<MakerRow[]> {
  const A = idea("HylqProofOfLiquidity");
  const rows: MakerRow[] = [];
  for (const [coin, asset] of [["BTC", 3], ["ETH", 4], ["HYPE", HYPE_PERP]] as const) {
    const r = await run([A.bytecode], [
      { abi: A.abi, fn: "createProgram", args: [asset, 50, 12, 100_000n * 10n ** 8n, parseEther("0.0001")], value: parseEther("1") },
      { abi: A.abi, fn: "quoteOf", args: [0n, EX.active] },
    ]);
    const q = r ? val<Record<string, bigint | number>>(r[1]) : null;
    if (q) rows.push({ coin, mid: f(q.mid1e8 as bigint, 1e8), bids: f(q.bidNotional1e8 as bigint, 1e8), asks: f(q.askNotional1e8 as bigint, 1e8), scored: f(q.scored1e8 as bigint, 1e8), seen: Number(q.ordersSeen), inBand: Number(q.ordersInBand) });
  }
  return rows;
}

export interface DuelResult { a: number | null; b: number | null; joined: boolean; earlySettleRefused: boolean }
async function duel(): Promise<DuelResult | null> {
  const A = idea("HylqDuel");
  const r = await run([A.bytecode], [
    { abi: A.abi, fn: "accountValue", args: [EX.active] },
    { abi: A.abi, fn: "accountValue", args: [EX.user] },
    { abi: A.abi, fn: "create", args: [600], via: EX.active as Hex, value: parseEther("0.1") },
    { abi: A.abi, fn: "join", args: [0n], via: EX.user as Hex, value: parseEther("0.1") },
    { abi: A.abi, fn: "settle", args: [0n] },
  ], [EX.active as Hex, EX.user as Hex]);
  if (!r) return null;
  return { a: f(val<bigint>(r[0]), 1e6), b: f(val<bigint>(r[1]), 1e6), joined: r[2].ok && r[3].ok, earlySettleRefused: !r[4].ok };
}

export interface Ideas { at: number; dollar: DollarResult | null; lp: DepthResult | null; hlp: NavResult | null; makers: MakerRow[]; duel: DuelResult | null }
let cache: { at: number; value: Ideas } | null = null;
let inflight: Promise<Ideas> | null = null;
/** All five simulations, cached for 30 s. Run two at a time: the public testnet RPC drops bursts. */
export async function runIdeas(): Promise<Ideas> {
  if (cache && Date.now() - cache.at < 30_000) return cache.value;
  inflight ??= (async () => {
    try {
      const [d, l] = await Promise.all([dollar(), hedgedLp()]);
      const [h, m] = await Promise.all([hlp(), makers()]);
      const value: Ideas = { at: Date.now(), dollar: d, lp: l, hlp: h, makers: m, duel: await duel() };
      if (d || l || h || m.length || value.duel) cache = { at: value.at, value };
      return value;
    } finally { inflight = null; }
  })();
  return inflight;
}
