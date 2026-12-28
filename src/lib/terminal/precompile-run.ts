import "server-only";
import { BaseError, ContractFunctionRevertedError, decodeAbiParameters, decodeErrorResult, encodeAbiParameters, encodeFunctionData, decodeFunctionResult, hexToString, isAddress, isHex, parseAbi, parseAbiParameters, size, type Abi, type Hex } from "viem";
import { labClient } from "@/lib/terminal/hypercore";
import { EX, LANES, READS, type ReadAnswer, type ReadSpec } from "@/lib/terminal/precompiles";

// Runs one catalogue read against Elysium testnet. eth_call only: nothing is signed or sent.
const addr = (n: number) => ("0x" + n.toString(16).padStart(40, "0")) as Hex;
const CORE = addr(0xe15);
const coreAbi = parseAbi([
  "function status() view returns (uint8 status, uint8 reason, uint64 since, uint64 coreHeight, uint64 coreTimeMs, uint64 blocksSincePin, uint64 coreAgeMs, uint64 epoch)",
  "function readCost(address read, uint64 inputLen, uint64 outputLen) view returns (uint64 gas, uint64 calldataGas)",
]);
/** Errors the precompiles and lanes answer with, so a refusal reads as a name and not as bytes. */
export const refusalAbi = parseAbi([
  "error NotPinned()", "error NotAvailable(uint64 at)", "error EL1ReadUnavailable(uint8 reason)", "error EL1ReadNoValue()", "error NotLive(uint8 status, uint64 coreAgeMs)",
  "error LinkNotSet(address account)", "error SubmitterNotSet(address account)", "error MalformedAction(string reason)", "error EmitInContractTx()",
  "error CallbackEscrowInsufficient(uint256 have, uint256 want)", "error BatchCount(uint256 count, uint64 max)", "error InstanceNotAdmitted(bytes32 instance)",
]);

function abiOf(spec: ReadSpec): Abi {
  const ins = spec.inputs.map((i) => `${i.type} ${i.name}`).join(", ");
  return parseAbi([`function ${spec.fn}(${ins}) view returns (${spec.out})`]) as Abi;
}

const memo = new Map<string, { at: number; v: unknown }>();
async function cached<T>(key: string, ms: number, run: () => Promise<T>): Promise<T> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.v as T;
  const v = await run();
  memo.set(key, { at: Date.now(), v });
  return v;
}
const coreHeight = () => cached("height", 1_500, async () => (await labClient.readContract({ address: CORE, abi: coreAbi, functionName: "status" }))[3]);
async function rawRead(id: string, args: unknown[]): Promise<readonly unknown[]> {
  const spec = READS.find((r) => r.id === id)!;
  const data = spec.inputs.length ? encodeAbiParameters(parseAbiParameters(spec.inputs.map((i) => i.type).join(", ")), args as never) : "0x";
  const r = await labClient.call({ to: addr(spec.at), data });
  return decodeAbiParameters(parseAbiParameters(spec.out), r.data ?? "0x");
}
/** Size decimals of a perp, kept for ten minutes: every perp price is an integer at 10^(6 - szDecimals). */
const perpDecimals = (perp: bigint) => cached(`sz${perp}`, 600_000, async () => {
  const [info] = (await rawRead("perpAssetInfo", [Number(perp)])) as [{ coin: string; szDecimals: number }];
  return { coin: info.coin, sz: Number(info.szDecimals) };
});
const tokenDecimals = (token: bigint) => cached(`tk${token}`, 600_000, async () => {
  const [info] = (await rawRead("tokenInfo", [Number(token)])) as [{ name: string; szDecimals: number; weiDecimals: number }];
  return { name: info.name, sz: Number(info.szDecimals), wei: Number(info.weiDecimals) };
});
/** Scales of an asset id as orders and fills report it: perps below 10,000 use the perp's own steps. */
async function assetScale(asset: number | bigint): Promise<{ coin: string; px: number; sz: number } | null> {
  const id = BigInt(asset);
  if (id >= 10_000n) return null;
  try { const d = await perpDecimals(id); return { coin: d.coin, px: 10 ** (6 - d.sz), sz: 10 ** d.sz }; } catch { return null; }
}
/** "buy 0.0774 BTC at $46,832", or raw units when the asset is not a perp we can scale. */
async function trade(o: { isBuy: boolean; sz: bigint; px: bigint }, asset: number | bigint): Promise<string> {
  const sc = await assetScale(asset);
  return sc ? `${o.isBuy ? "buy" : "sell"} ${n(Number(o.sz) / sc.sz)} ${sc.coin} at ${usd(Number(o.px) / sc.px)}` : `${o.isBuy ? "buy" : "sell"} ${o.sz} of asset ${asset} at ${o.px} (raw units)`;
}
const bookDecimals = (asset: bigint) => cached(`bk${asset}`, 600_000, async () => {
  const [px, sz] = (await rawRead("l2BookInfo", [Number(asset)])) as [number, number];
  return { px: Number(px), sz: Number(sz) };
});

function parseArg(type: string, text: string): unknown {
  const t = text.trim();
  if (type === "address") { if (!isAddress(t, { strict: false })) throw new Error(`"${t.slice(0, 20)}" is not an address`); return t.toLowerCase(); }
  if (type === "bytes") { if (!isHex(t) || t.length % 2) throw new Error("input must be hex bytes"); return t; }
  const clean = t.replace(/[,_\s]/g, "");
  if (!/^\d+$/.test(clean)) throw new Error(`"${t.slice(0, 20)}" is not a whole number`);
  const v = BigInt(clean);
  const bits = Number(type.slice(4));
  if (v >= 1n << BigInt(bits)) throw new Error(`${t} does not fit ${type}`);
  return bits <= 32 ? Number(v) : v;
}

/** "latest" and "latest-N" stand for the newest HyperCore height, or the newest page of a paged history. */
async function resolve(spec: ReadSpec, texts: string[]): Promise<string[]> {
  const out = [...texts];
  for (let i = 0; i < spec.inputs.length; i++) {
    const t = (out[i] ?? spec.inputs[i].def).trim();
    out[i] = t;
    const m = /^latest(?:-(\d+))?$/.exec(t);
    if (!m) continue;
    if (spec.inputs[i].name === "page") {
      const info = spec.id === "fundingHistory" ? await callSpec(READS.find((r) => r.id === "fundingInfo")!, [parseArg("uint32", out[0])])
        : await rawRead(spec.id === "userFills" ? "userFillsInfo" : "userOrderStatusesInfo", [parseArg("address", out[0])]);
      const next = BigInt((info as readonly unknown[])[spec.id === "fundingHistory" ? 2 : 1] as bigint);
      out[i] = (next > 0n ? (next - 1n) / 10n : 0n).toString();
    } else out[i] = ((await coreHeight()) - BigInt(m[1] ?? 0)).toString();
  }
  return out;
}

async function callSpec(spec: ReadSpec, args: unknown[]): Promise<readonly unknown[]> {
  if (!spec.selector) return rawRead(spec.id, args);
  const abi = abiOf(spec);
  const r = await labClient.call({ to: addr(spec.at), data: encodeFunctionData({ abi, functionName: spec.fn, args }) });
  const d = decodeFunctionResult({ abi, functionName: spec.fn, data: r.data ?? "0x" });
  return (Array.isArray(d) ? d : [d]) as readonly unknown[];
}

// Presentation
const n = (v: number, d = 6) => v.toLocaleString("en-US", { maximumSignificantDigits: d });
const usd = (v: number) => "$" + n(v, 6);
const when = (ms: number) => new Date(ms).toISOString().replace("T", " ").replace(/\.\d+Z$/, " UTC");
const text32 = (h: string) => { try { const s = hexToString(h as Hex).replace(/\0+$/, ""); return /^[\x20-\x7e]+$/.test(s) ? s : null; } catch { return null; } };
const shortHex = (h: string) => (h.length > 22 ? `${h.slice(0, 8)}…${h.slice(-4)}` : h);

/** Decoded values as plain JSON: bigints as strings, text-like bytes32 as text. */
function plain(v: unknown): unknown {
  if (typeof v === "bigint") return v.toString();
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  if (typeof v === "string" && /^0x[0-9a-f]{64}$/i.test(v)) return text32(v) ?? v;
  return v;
}
function named(spec: ReadSpec, values: readonly unknown[]): Record<string, unknown> {
  const params = parseAbiParameters(spec.out);
  return Object.fromEntries(params.map((p, i) => [p.name || `value${i}`, plain(values[i])]));
}
function brief(v: unknown, key = ""): string {
  if (Array.isArray(v)) return v.length === 0 ? "none" : `${v.length} ${v.length === 1 ? "item" : "items"}`;
  if (v && typeof v === "object") return Object.entries(v).map(([k, x]) => `${k} ${brief(x, k)}`).join(", ");
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (typeof v === "string" && /^\d+$/.test(v)) {
    const num = Number(v);
    if (/time|Ms$|pinnedAt|since|timestamp/i.test(key) && !/window|Age/i.test(key)) {
      if (num > 1e12) return when(num);
      if (num > 1.5e9 && num < 4e9) return when(num * 1000);
    }
    return BigInt(v).toLocaleString("en-US");
  }
  if (typeof v === "string" && v.startsWith("0x")) return shortHex(v);
  return String(v);
}

const STATUS_NAME = ["LIVE", "LAGGING", "DOWN", "HALTED"], REASON_NAME = ["none", "halted", "stale", "unavailable"];
const ORDER_STATE = ["unknown", "open", "filled", "canceled", "rejected", "other"];
const e8 = (v: unknown) => Number(v as bigint) / 1e8;

/** A sentence for the reads people look at most; everything else falls back to "name value" pairs. */
async function sentence(spec: ReadSpec, args: unknown[], out: readonly unknown[], fields: Record<string, unknown>): Promise<string> {
  const big = (i: number) => BigInt(args[i] as number | bigint);
  switch (spec.id) {
    case "status": return `${STATUS_NAME[Number(out[0])] ?? out[0]}, reason ${REASON_NAME[Number(out[1])] ?? out[1]}, HyperCore block ${n(Number(out[3]), 12)}, ${n(Number(out[6]))} ms old, ${out[5]} blocks since the last pin`;
    case "requireLive": return `live: HyperCore block ${n(Number(out[0]), 12)} at ${when(Number(out[1]))}`;
    case "readCost": return `gas ${n(Number(out[0]))}, of which calldata ${n(Number(out[1]))}`;
    case "markPx": case "oraclePx": { const d = await perpDecimals(big(0)); return `${usd(Number(out[0]) / 10 ** (6 - d.sz))} (${d.coin}; raw ${out[0]}, scaled by 10^${6 - d.sz})`; }
    case "bbo": { const d = await perpDecimals(big(0)); const s = 10 ** (6 - d.sz); const [b, a] = [Number(out[0]) / s, Number(out[1]) / s]; return `bid ${usd(b)}, ask ${usd(a)}${b > 0 && a > 0 ? `, spread ${n((a / b - 1) * 100, 3)}%` : ""} (${d.coin})`; }
    case "perpAssetInfo": { const i = out[0] as { coin: string; szDecimals: number; maxLeverage: number; onlyIsolated: boolean; marginTableId: number }; return `${i.coin}: size decimals ${i.szDecimals}, max leverage ${i.maxLeverage}x, margin table ${i.marginTableId}${i.onlyIsolated ? ", isolated only" : ""}`; }
    case "blockTimeMs": return `${when(Number(out[0]))} (${out[0]} ms)`;
    case "spotPx": { try { const [info] = (await rawRead("spotInfo", [Number(big(0))])) as [{ name: string; tokens: readonly bigint[] }]; const t = await tokenDecimals(info.tokens[0]); return `${usd(Number(out[0]) / 10 ** (8 - t.sz))} (${t.name}; raw ${out[0]}, scaled by 10^${8 - t.sz})`; } catch { return `raw ${out[0]}`; } }
    case "spotBalance": { const t = await tokenDecimals(big(1)); const u = 10 ** t.wei; return `total ${n(Number(out[0]) / u, 12)} ${t.name}, on hold ${n(Number(out[1]) / u, 12)}`; }
    case "tokenSupply": { const sp = out[0] as { maxSupply: bigint; totalSupply: bigint; circulatingSupply: bigint; futureEmissions: bigint }; const t = await tokenDecimals(big(0)); const u = 10 ** t.wei; return `max ${n(Number(sp.maxSupply) / u, 12)} ${t.name}, total ${n(Number(sp.totalSupply) / u, 12)}, circulating ${n(Number(sp.circulatingSupply) / u, 12)}`; }
    case "tokenInfo": { const i = out[0] as { name: string; spots: readonly bigint[]; szDecimals: number; weiDecimals: number; evmContract: string }; return `${i.name}: ${i.spots.length} spot markets, size decimals ${i.szDecimals}, wei decimals ${i.weiDecimals}${BigInt(i.evmContract) === 0n ? "" : `, EVM contract ${shortHex(i.evmContract)}`}`; }
    case "spotInfo": { const i = out[0] as { name: string; tokens: readonly bigint[] }; return `${i.name}: tokens ${i.tokens[0]} and ${i.tokens[1]}`; }
    case "userVaultEquity": return `equity ${n(Number(out[0]) / 1e6, 9)} USDC${Number(out[1]) ? `, locked until ${when(Number(out[1]))}` : ", not locked"}`;
    case "borrowLendReserveState": { const t = await tokenDecimals(big(0)); return `borrow ${Number(out[0]) / 100}% a year, supply ${Number(out[1]) / 100}%, utilisation ${Number(out[3]) / 100}%, loan-to-value ${Number(out[5]) / 100}%, balance ${n(Number(out[2]) / 10 ** t.wei, 12)} ${t.name}`; }
    case "delegatorSummary": return `delegated ${n(Number(out[0]) / 1e8, 12)} HYPE, undelegated ${n(Number(out[1]) / 1e8, 12)}, pending withdrawal ${n(Number(out[2]) / 1e8, 12)}`;
    case "coreBlock": case "coreBlockAt": return `HyperCore block ${n(Number(out[0]), 12)} at ${when(Number(out[1]))}, pinned in Elysium block ${n(Number(out[3]), 12)}`;
    case "fillsAnchor": case "orderStatusesAnchor": case "fundingAnchor": { const a = out[0] as { height: bigint; windowMs: bigint; maxItems: bigint; digest: string }; const h = Number(a.windowMs) / 3_600_000; return `kept for ${h >= 1 ? `${n(h)} h` : `${n(h * 60)} min`}, at most ${n(Number(a.maxItems))} items; digest ${shortHex(a.digest)} at block ${n(Number(a.height), 12)}`; }
    case "withdrawable": return `${n(Number(out[0]) / 1e6, 9)} USDC`;
    case "accountMarginSummary": return `account value ${n(Number(out[0]) / 1e6, 9)} USDC, margin used ${n(Number(out[1]) / 1e6, 9)}, position notional ${n(Number(out[2]) / 1e6, 9)}`;
    case "position": case "position2": { const p = out[0] as { szi: bigint; entryNtl: bigint; leverage: number; isIsolated: boolean }; const d = await perpDecimals(big(1)); return `size ${n(Number(p.szi) / 10 ** d.sz)} ${d.coin}, entry notional ${n(Number(p.entryNtl) / 1e6, 9)} USDC, ${p.leverage}x ${p.isIsolated ? "isolated" : "cross"}`; }
    case "l2Book": { const lv = out[0] as { px: bigint; sz: bigint; n: bigint }[]; if (!lv.length) return "no levels on this page"; const d = await bookDecimals(big(0)); const depth = lv.reduce((s, l) => s + (Number(l.px) / 10 ** d.px) * (Number(l.sz) / 10 ** d.sz), 0); return `${lv.length} levels, best ${usd(Number(lv[0].px) / 10 ** d.px)} for ${n(Number(lv[0].sz) / 10 ** d.sz)}, ${usd(depth)} resting on this page`; }
    case "fundingRate": { const f = out[0] as { rate: bigint; timeMs: bigint; height: bigint }; if (f.height === 0n) return "no payment in the window"; const r = Number(f.rate) / 1e10; return `${n(r * 100, 4)}% an hour (${n(r * 24 * 365 * 100, 4)}% a year), paid ${when(Number(f.timeMs))}`; }
    case "fundingHistory": { const p = out[0] as { rate: bigint }[]; if (!p.length) return "no payments on this page"; const avg = p.reduce((s, x) => s + Number(x.rate), 0) / p.length / 1e10; return `${p.length} payments, average ${n(avg * 100, 4)}% an hour, newest ${n((Number(p[p.length - 1].rate) / 1e10) * 100, 4)}%`; }
    case "userFills": case "userTwapSliceFills": { const f = out[0] as { isBuy: boolean; px: bigint; sz: bigint; asset: number; time: bigint; fee: bigint }[]; if (!f.length) return "no fills on this page"; const l = f[f.length - 1]; return `${f.length} fills, newest ${await trade(l, l.asset)}, ${when(Number(l.time))}`; }
    case "userOrderStatuses": { const st = out[0] as { isBuy: boolean; limitPx: bigint; sz: bigint; asset: number; status: Hex }[]; if (!st.length) return "no changes on this page"; const l = st[st.length - 1]; return `${st.length} changes, newest ${text32(l.status) ?? "?"}: ${await trade({ isBuy: l.isBuy, sz: l.sz, px: l.limitPx }, l.asset)}`; }
    case "openOrders": { const o = out[0] as { isBuy: boolean; limitPx: bigint; sz: bigint }[]; return o.length ? `${o.length} orders${out[2] ? " (more exist)" : ""}, first ${await trade({ isBuy: o[0].isBuy, sz: o[0].sz, px: o[0].limitPx }, big(1))}` : "no open orders"; }
    case "userOpenOrders": { const o = out[0] as { asset: number; order: { isBuy: boolean; limitPx: bigint; sz: bigint } }[]; return o.length ? `${o.length} of ${Number(out[2]).toLocaleString("en-US")} orders, first ${await trade({ isBuy: o[0].order.isBuy, sz: o[0].order.sz, px: o[0].order.limitPx }, o[0].asset)}` : "no open orders"; }
    case "orderByCloid": { const o = out[1] as { state: number; status: Hex }; return o.state === 0 ? "no order with this id" : `${ORDER_STATE[o.state] ?? o.state}${out[0] ? ", still working" : ""}: ${text32(o.status) ?? ""}`; }
    case "orderStatusByOid": case "orderStatusByCloid": return out[0] ? `found at sequence ${out[1]}` : "no change is kept for this id";
    case "priceRange": { const p = out[0] as { value: bigint; height: bigint }[]; if (!p.length) return "no points"; const d = Number(args[0]) === 2 ? null : await perpDecimals(big(1)); const s = d ? 10 ** (6 - d.sz) : 1; const v = p.map((x) => Number(x.value) / s); return `${p.length} blocks, ${d ? usd(v[0]) : v[0]} to ${d ? usd(v[v.length - 1]) : v[v.length - 1]}, mean ${d ? usd(v.reduce((a, b) => a + b, 0) / v.length) : n(v.reduce((a, b) => a + b, 0) / v.length)}`; }
    case "bboRange": { const p = out[0] as { bid: bigint; ask: bigint }[]; if (!p.length) return "no points"; const d = await perpDecimals(big(0)); const s = 10 ** (6 - d.sz); const l = p[p.length - 1]; return `${p.length} blocks, the last ${usd(Number(l.bid) / s)} to ${usd(Number(l.ask) / s)}`; }
    case "at": { const h = out[0] as Hex; return size(h) === 32 ? `raw ${BigInt(h).toLocaleString("en-US")} (${shortHex(h)})` : `${size(h)} bytes ${shortHex(h)}`; }
    case "linkOf": { const l = out[0] as bigint; if (l === 0n) return "not linked"; return `HyperCore account 0x${(l & ((1n << 160n) - 1n)).toString(16).padStart(40, "0")}, agent number ${(l >> 160n) & 0xffffffffn}, epoch ${l >> 192n}`; }
    case "minCallbackGasPrice": return `${n(Number(out[0]) / 1e9)} gwei`;
    case "callbackCost": case "callbackBalanceOf": case "callbackBalanceOf2": return `${n(Number(out[0]) / 1e18, 10)} HYPE`;
    case "lanes": return (out[0] as string[]).map((a) => "0x" + BigInt(a).toString(16)).join(", ");
    default: return brief(Object.keys(fields).length === 1 ? Object.values(fields)[0] : fields);
  }
}

function refusal(e: unknown): string {
  if (e instanceof BaseError) {
    const rev = e.walk((x) => x instanceof ContractFunctionRevertedError);
    const data = (e.walk((x) => typeof (x as { data?: unknown }).data === "string") as { data?: Hex } | null)?.data;
    if (data && data !== "0x") {
      try { const d = decodeErrorResult({ abi: refusalAbi, data }); return `${d.errorName}(${(d.args ?? []).map((a) => String(a)).join(", ")})`; } catch { return `refused with ${shortHex(data)}`; }
    }
    if (rev) return "refused";
    const m = e.shortMessage || e.message;
    if (/429|rate/i.test(m)) return "the public testnet node is rate limiting; try again in a few seconds";
    if (/revert/i.test(m)) return "no data for these inputs";
    return m.split("\n")[0].slice(0, 140);
  }
  return e instanceof Error ? e.message.slice(0, 140) : "failed";
}

export async function runRead(id: string, texts: string[]): Promise<ReadAnswer> {
  const spec = READS.find((r) => r.id === id);
  if (!spec) throw new Error("unknown read");
  const t0 = Date.now();
  const to = addr(spec.at);
  let used = texts, data: Hex = "0x";
  try {
    used = await resolve(spec, texts);
    const args = spec.inputs.map((inp, i) => parseArg(inp.type, used[i]));
    data = spec.selector ? encodeFunctionData({ abi: abiOf(spec), functionName: spec.fn, args })
      : spec.inputs.length ? encodeAbiParameters(parseAbiParameters(spec.inputs.map((i) => i.type).join(", ")), args as never) : "0x";
    const r = await labClient.call({ to, data });
    const raw = r.data ?? "0x";
    if (raw === "0x") return { ok: false, answer: "no data for these inputs", fields: null, gas: null, ms: Date.now() - t0, to, data, used };
    const out = spec.selector ? await (async () => { const d = decodeFunctionResult({ abi: abiOf(spec), functionName: spec.fn, data: raw }); return (parseAbiParameters(spec.out).length > 1 ? d : [d]) as readonly unknown[]; })() : decodeAbiParameters(parseAbiParameters(spec.out), raw);
    const fields = named(spec, out);
    // What the read costs a contract, as the chain itself quotes it. Only the 0x8.. reads are metered this way.
    let gas: number | null = null;
    if (spec.at >= 0x800 && spec.at <= 0x8ff) {
      try { gas = Number((await labClient.readContract({ address: CORE, abi: coreAbi, functionName: "readCost", args: [to, BigInt(size(data)), BigInt(size(raw))] }))[0]); } catch { gas = null; }
    }
    return { ok: true, answer: await sentence(spec, args, out, fields), fields, gas, ms: Date.now() - t0, to, data, used };
  } catch (e) {
    return { ok: false, answer: refusal(e), fields: null, gas: null, ms: Date.now() - t0, to, data, used };
  }
}

// Order dry run: what a contract would send through EL1Write, and what the lane answers. Simulated, never sent.
const laneAbi = parseAbi([
  "struct OrderElem { uint32 asset; bool isBuy; uint64 limitPx; uint64 sz; bool reduceOnly; uint8 tif; uint128 cloid; }",
  "function encodeBatchLimitOrder(OrderElem[] orders) pure returns (bytes payload)",
  "function nextIntentId(address account, bytes action) view returns (bytes32 intentId)",
  "function cloidFor(bytes32 intentId) pure returns (uint128 cloid)",
  "function emitIntent(bytes action) returns (bytes32 intentId)",
  "function submitterInForce(address account) view returns (bytes32 instance)",
]);
const registryAbi = parseAbi(["function linkOf(address account) view returns (uint256 link)"]);

export interface DryRun {
  ok: boolean; error?: string;
  coin?: string; mark?: number; limit?: number; size?: number; notional?: number; side?: "buy" | "sell";
  coreHeight?: string; ageMs?: number;
  emitter?: string; coreAccount?: string | null; agentNumber?: number | null;
  payload?: string; payloadBytes?: number; intentId?: string | null; cloid?: string | null;
  verdict?: "accepted" | "refused"; verdictDetail?: string;
  steps?: { name: string; to: string; note: string }[];
}

export async function orderDryRun(q: { perp: number; buy: boolean; usd: number; awayPct: number; emitter: string; lane: "canonical" | "attested" }): Promise<DryRun> {
  try {
    if (!isAddress(q.emitter, { strict: false })) throw new Error("emitter is not an address");
    const emitter = q.emitter.toLowerCase() as Hex;
    const lane = addr(q.lane === "attested" ? LANES.attested : LANES.canonical);
    const st = await labClient.readContract({ address: CORE, abi: coreAbi, functionName: "status" });
    if (st[0] !== 0 || st[6] > 5_000n) return { ok: false, error: `HyperCore data is not live (status ${STATUS_NAME[st[0]] ?? st[0]}, ${st[6]} ms old); a contract would stop here.` };
    const d = await perpDecimals(BigInt(q.perp));
    const [rawMark] = (await rawRead("markPx", [q.perp])) as [bigint];
    if (rawMark === 0n) throw new Error("this market has no mark price");
    // HyperCore's price steps: at most five significant digits, and 6 - szDecimals decimals.
    const moved = (rawMark * BigInt(Math.round((100 + (q.buy ? -q.awayPct : q.awayPct)) * 100))) / 10_000n;
    const step = 10n ** BigInt(Math.max(0, moved.toString().length - 5));
    const limitRaw = moved - (moved % step);
    if (limitRaw === 0n) throw new Error("no price left at this distance from the mark");
    const pxScale = 10n ** BigInt(6 - d.sz);
    // Size in whole steps of 10^-szDecimals, rounded up so the order is worth at least the dollars asked.
    const usdMicro = BigInt(Math.round(q.usd * 1e6));
    const szSteps = (usdMicro * pxScale * 10n ** BigInt(d.sz) + limitRaw * 1_000_000n - 1n) / (limitRaw * 1_000_000n);
    const limitPx = (limitRaw * 100_000_000n) / pxScale, sz = (szSteps * 100_000_000n) / 10n ** BigInt(d.sz);
    const order = { asset: q.perp, isBuy: q.buy, limitPx, sz, reduceOnly: false, tif: 2, cloid: 0n };
    const payload = await labClient.readContract({ address: lane, abi: laneAbi, functionName: "encodeBatchLimitOrder", args: [[order]] });
    const link = await labClient.readContract({ address: addr(LANES.registry), abi: registryAbi, functionName: "linkOf", args: [emitter] });
    const coreAccount = link === 0n ? null : "0x" + (link & ((1n << 160n) - 1n)).toString(16).padStart(40, "0");
    let intentId: string | null = null, cloid: string | null = null;
    try {
      intentId = await labClient.readContract({ address: lane, abi: laneAbi, functionName: "nextIntentId", args: [emitter, payload] });
      cloid = "0x" + (await labClient.readContract({ address: lane, abi: laneAbi, functionName: "cloidFor", args: [intentId as Hex] })).toString(16).padStart(32, "0");
    } catch { /* shown as unknown */ }
    let verdict: "accepted" | "refused" = "refused", verdictDetail = "";
    try {
      const sim = await labClient.call({ account: emitter, to: lane, data: encodeFunctionData({ abi: laneAbi, functionName: "emitIntent", args: [payload] }) });
      verdict = "accepted"; verdictDetail = `the lane would log intent ${shortHex(sim.data ?? "0x")}`;
    } catch (e) { verdictDetail = refusal(e); }
    const limit = Number(limitRaw) / Number(pxScale), sizeH = Number(szSteps) / 10 ** d.sz;
    return {
      ok: true, coin: d.coin, mark: Number(rawMark) / Number(pxScale), limit, size: sizeH, notional: limit * sizeH, side: q.buy ? "buy" : "sell",
      coreHeight: st[3].toString(), ageMs: Number(st[6]), emitter, coreAccount, agentNumber: link === 0n ? null : Number((link >> 160n) & 0xffffffffn),
      payload, payloadBytes: size(payload), intentId, cloid, verdict, verdictDetail,
      steps: [
        { name: "requireLive(5000)", to: "0xe15", note: `HyperCore block ${st[3]} is ${st[6]} ms old` },
        { name: `perpAssetInfo(${q.perp})`, to: "0x80a", note: `${d.coin}, size decimals ${d.sz}` },
        { name: `markPx(${q.perp})`, to: "0x806", note: `raw ${rawMark}` },
        { name: "encodeBatchLimitOrder", to: "0x" + (q.lane === "attested" ? LANES.attested : LANES.canonical).toString(16), note: `${size(payload)} bytes of action` },
        { name: "linkOf(emitter)", to: "0x3335", note: coreAccount ? `trades for ${shortHex(coreAccount)}` : "not linked" },
        { name: "emitIntent(action)", to: "0x" + (q.lane === "attested" ? LANES.attested : LANES.canonical).toString(16), note: "simulated with eth_call, not sent" },
      ],
    };
  } catch (e) { return { ok: false, error: refusal(e) }; }
}
export { EX };
