import "server-only";
import { db } from "../db";
import { CHAIN_ID } from "./data";
import { amountsForLiquidity } from "./liquidity-tx";
import { getSqrtPriceAtTick } from "./tickmath";

/**
 * HYLQ points, season 1: liquidity provided to the HYPE/HYLQ Uniswap v4 pool through Uniswap's PositionManager
 * earns 1 point per US dollar of in-range liquidity per day, counted hour by hour from indexed chain data.
 * Points are a tally kept by this site; they are not a token and nothing is paid out by this code.
 */
export const REWARD_POOL = "0x0db7e0f143e646af6711173d3f2343f8634b0f4054b0fd5bbb9598d9085b3d60";
export const SEASON_START = "2026-12-22T00:00:00Z";
/** Season 1 closed here (Rizky, 28 Dec 2026). Hours after it earn nothing; points up to it stay. */
export const SEASON_END = "2026-12-28T09:00:00Z";
export const POINTS_PER_USD_DAY = 1;
const POSITION_MANAGER = "0x1d1c51b9d07fd27d36412a2b66cc23d19eb3e518";
const NATIVE = "0x0000000000000000000000000000000000000000";
const LN_TICK = Math.log(1.0001);

export interface PointsRow { owner: string; points: number; liquidityUsd: number; positions: number; inRange: number }
export interface Points {
  rows: PointsRow[];
  totalPoints: number;
  liquidityUsd: number;
  /** Hours of the season counted so far. */
  hours: number;
  asOf: string;
}

let memo: { at: number; value: Points } | null = null;

export async function getPoints(): Promise<Points> {
  if (memo && Date.now() - memo.at < 60_000) return memo.value;
  const sql = await db();
  const start = new Date(SEASON_START);
  const [events, hourly, hypeSrc] = await Promise.all([
    sql<{ salt: string; t: Date; lo: number; hi: number; d: string }[]>`
      SELECT salt, block_time AS t, tick_lower AS lo, tick_upper AS hi, liquidity_delta::text AS d FROM pool_events
      WHERE chain_id = ${CHAIN_ID} AND pool_id = ${REWARD_POOL} AND kind = 'modify_liquidity' AND sender = ${POSITION_MANAGER}
      ORDER BY block_number, log_index`,
    sql<{ hour: Date; close_tick: number }[]>`
      SELECT hour, close_tick FROM pool_hourly WHERE chain_id = ${CHAIN_ID} AND pool_id = ${REWARD_POOL} ORDER BY hour`,
    sql<{ source_pool: string | null; price: number | null }[]>`
      SELECT source_pool, (usd_x36_per_raw / 1e18)::float8 AS price FROM token_prices WHERE chain_id = ${CHAIN_ID} AND token = ${NATIVE}`,
  ]);
  const hype = hypeSrc[0];
  const hypeHours = hype?.source_pool
    ? await sql<{ hour: Date; close_tick: number }[]>`
        SELECT hour, close_tick FROM pool_hourly WHERE chain_id = ${CHAIN_ID} AND pool_id = ${hype.source_pool} AND hour >= ${start}::timestamptz - interval '2 days' ORDER BY hour`
    : [];
  const ids = [...new Set(events.map((e) => BigInt(e.salt).toString()))];
  const owners = ids.length
    ? await sql<{ token_id: string; owner: string }[]>`SELECT token_id::text, owner FROM positions WHERE chain_id = ${CHAIN_ID} AND token_id IN ${sql(ids)}`
    : [];
  const ownerOf = new Map(owners.map((o) => [o.token_id, o.owner]));

  // Hour grid of the season so far; a tick is carried forward through hours without swaps.
  const end = Math.min(Math.floor(Date.now() / 3_600_000) * 3_600_000, new Date(SEASON_END).getTime());
  const grid: number[] = [];
  for (let g = start.getTime() + 3_600_000; g <= end; g += 3_600_000) grid.push(g);
  const carry = (rows: { hour: Date; close_tick: number }[]) => {
    let j = 0, last: number | null = null;
    return (g: number) => { while (j < rows.length && rows[j].hour.getTime() < g) last = rows[j++].close_tick; return last; };
  };
  const poolTick = carry(hourly), hypeTick = carry(hypeHours);
  // HYPE/USDC reference pool: HYPE is currency0 (18 decimals), USDC currency1 (6 decimals).
  const hypeUsd = (t: number | null) => (t === null ? hype?.price ?? null : Math.exp(t * LN_TICK) * 1e12);

  type Pos = { id: string; lo: number; hi: number; liq: bigint };
  const pos = new Map<string, Pos>();
  const acc = new Map<string, PointsRow>();
  const row = (owner: string) => acc.get(owner) ?? acc.set(owner, { owner, points: 0, liquidityUsd: 0, positions: 0, inRange: 0 }).get(owner)!;
  /** USD value of a position at `tick`, or null when it is out of range or cannot be priced. */
  const value = (p: Pos, tick: number, usd: number): number | null => {
    if (p.liq <= 0n || tick < p.lo || tick >= p.hi) return null;
    const { amount0, amount1 } = amountsForLiquidity(getSqrtPriceAtTick(tick), p.lo, p.hi, p.liq);
    // currency0 is native HYPE; HYLQ (currency1, 18 decimals) is worth 1 / 1.0001^tick HYPE per unit.
    return ((Number(amount0) + Number(amount1) / Math.exp(tick * LN_TICK)) / 1e18) * usd;
  };
  let k = 0;
  const apply = (until: number) => {
    for (; k < events.length && events[k].t.getTime() < until; k++) {
      const e = events[k], id = BigInt(e.salt).toString(), key = `${id}:${e.lo}:${e.hi}`;
      const p = pos.get(key) ?? pos.set(key, { id, lo: e.lo, hi: e.hi, liq: 0n }).get(key)!;
      p.liq += BigInt(e.d);
    }
  };
  for (const g of grid) {
    apply(g);
    const tick = poolTick(g), usd = hypeUsd(hypeTick(g));
    if (tick === null || usd === null) continue;
    for (const p of pos.values()) {
      const owner = ownerOf.get(p.id);
      const v = owner && owner !== NATIVE ? value(p, tick, usd) : null;
      if (v !== null) row(owner!).points += (v * POINTS_PER_USD_DAY) / 24;
    }
  }
  // Current standing: everything up to now, at the latest price.
  apply(Number.MAX_SAFE_INTEGER);
  const nowTick = hourly.length ? hourly[hourly.length - 1].close_tick : null, nowUsd = hype?.price ?? null;
  for (const p of pos.values()) {
    const owner = ownerOf.get(p.id);
    if (!owner || owner === NATIVE || p.liq <= 0n) continue;
    const r = row(owner);
    r.positions++;
    const v = nowTick !== null && nowUsd !== null ? value(p, nowTick, nowUsd) : null;
    if (v !== null) { r.inRange++; r.liquidityUsd += v; }
  }
  const rows = [...acc.values()].filter((r) => r.points > 0 || r.positions > 0).sort((a, b) => b.points - a.points || b.liquidityUsd - a.liquidityUsd);
  const out: Points = { rows, totalPoints: rows.reduce((s, r) => s + r.points, 0), liquidityUsd: rows.reduce((s, r) => s + r.liquidityUsd, 0), hours: grid.length, asOf: new Date().toISOString() };
  memo = { at: Date.now(), value: out };
  return out;
}
