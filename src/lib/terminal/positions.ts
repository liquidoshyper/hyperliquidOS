import "server-only";
import { createPublicClient, http, parseAbi } from "viem";
import { db } from "@/lib/db";
import { CHAIN_ID, type TokenRef } from "./data";

const POSITION_MANAGER = "0x1d1c51b9d07fd27d36412a2b66cc23d19eb3e518";
const STATE_VIEW = "0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE";
const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";
const Q128 = 1n << 128n;
const MASK256 = (1n << 256n) - 1n;

const stateView = parseAbi([
  "function getPositionInfo(bytes32 poolId, address owner, int24 tickLower, int24 tickUpper, bytes32 salt) view returns (uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128)",
  "function getFeeGrowthInside(bytes32 poolId, int24 tickLower, int24 tickUpper) view returns (uint256 feeGrowthInside0X128, uint256 feeGrowthInside1X128)",
]);

export interface Position {
  /** "v4" positions sit in the v4 PositionManager, "v3" ones in the v3 NonfungiblePositionManager. */
  protocol: "v3" | "v4";
  tokenId: string;
  poolId: string;
  token0: TokenRef;
  token1: TokenRef;
  fee: number;
  hooks: string;
  /** Tick spacing of the pool; 0 when unknown (v3 rows, where it is not needed here). */
  tickSpacing: number;
  tickLower: number;
  tickUpper: number;
  currentTick: number | null;
  inRange: boolean | null;
  liquidity: string;
  /** Whole-token amounts the position holds at the current price. Display only. */
  amount0: number | null;
  amount1: number | null;
  /** Uncollected LP fees, whole tokens. Null when the chain could not be asked. */
  fees0: number | null;
  fees1: number | null;
  price0Usd: number | null;
  price1Usd: number | null;
  valueUsd: number | null;
  feesUsd: number | null;
}

export interface PositionsResult {
  positions: Position[];
  closed: number;
  truncated: boolean;
  feesLive: boolean;
  indexedTo: number | null;
}

const LIMIT = 100;
const V3_LIMIT = 60;
const V3_POSITION_MANAGER = "0xf025e0fe9e331a0ef05c2ad3c4e9c64b625cda6f"; // its factory() is the v3 factory indexed here
const MAX128 = (1n << 128n) - 1n;
const nfpm = parseAbi([
  "function balanceOf(address owner) view returns (uint256)",
  "function tokenOfOwnerByIndex(address owner, uint256 index) view returns (uint256)",
  "function positions(uint256 tokenId) view returns (uint96 nonce, address operator, address token0, address token1, uint24 fee, int24 tickLower, int24 tickUpper, uint128 liquidity, uint256 feeGrowthInside0LastX128, uint256 feeGrowthInside1LastX128, uint128 tokensOwed0, uint128 tokensOwed1)",
  "struct CollectParams { uint256 tokenId; address recipient; uint128 amount0Max; uint128 amount1Max; }",
  "function collect(CollectParams params) payable returns (uint256 amount0, uint256 amount1)",
]);

function rpc() {
  const url = process.env.ELYSIUM_RPC_URL || "https://rpc.elysium.kinetiq.xyz";
  const auth = process.env.ELYSIUM_RPC_AUTHORIZATION;
  return createPublicClient({ transport: http(url, { timeout: 6000, retryCount: 1, fetchOptions: auth ? { headers: { Authorization: auth } } : undefined }) });
}

/**
 * Open Uniswap v3 positions of `owner`, read straight from the v3 position NFT contract (it lists a
 * wallet's NFTs itself, so nothing is indexed for this). Fees are what collect() would pay out right
 * now, found by asking the chain to dry-run it as the owner. Read-only.
 */
async function listV3Positions(address: `0x${string}`): Promise<{ positions: Position[]; closed: number; truncated: boolean; live: boolean }> {
  const client = rpc();
  const count = Number(await client.readContract({ address: V3_POSITION_MANAGER, abi: nfpm, functionName: "balanceOf", args: [address] }));
  if (!count) return { positions: [], closed: 0, truncated: false, live: true };
  const n = Math.min(count, V3_LIMIT);
  // Newest NFTs first: the enumeration appends, so the last indexes are the latest mints.
  const idx = Array.from({ length: n }, (_, i) => BigInt(count - 1 - i));
  const ids = (await client.multicall({ multicallAddress: MULTICALL3, allowFailure: false, contracts: idx.map((i) => ({ address: V3_POSITION_MANAGER, abi: nfpm, functionName: "tokenOfOwnerByIndex", args: [address, i] } as const)) })) as bigint[];
  const infos = await client.multicall({ multicallAddress: MULTICALL3, allowFailure: true, contracts: ids.map((id) => ({ address: V3_POSITION_MANAGER, abi: nfpm, functionName: "positions", args: [id] } as const)) });
  type Raw = { id: bigint; token0: string; token1: string; fee: number; lo: number; hi: number; liquidity: bigint; owed0: bigint; owed1: bigint };
  const raw: Raw[] = [];
  let closed = 0;
  infos.forEach((r, i) => {
    if (r.status !== "success") return;
    const v = r.result as readonly [bigint, string, string, string, number, number, number, bigint, bigint, bigint, bigint, bigint];
    if (v[7] === 0n && v[10] === 0n && v[11] === 0n) { closed++; return; }
    raw.push({ id: ids[i], token0: v[2].toLowerCase(), token1: v[3].toLowerCase(), fee: v[4], lo: v[5], hi: v[6], liquidity: v[7], owed0: v[10], owed1: v[11] });
  });
  if (!raw.length) return { positions: [], closed, truncated: count > V3_LIMIT, live: true };

  const fees = await Promise.all(raw.map(async (p) => {
    try {
      const res = await client.simulateContract({ account: address, address: V3_POSITION_MANAGER, abi: nfpm, functionName: "collect", args: [{ tokenId: p.id, recipient: address, amount0Max: MAX128, amount1Max: MAX128 }] });
      return res.result as readonly [bigint, bigint];
    } catch { return null; }
  }));

  const sql = await db();
  const pools = await sql`
    SELECT p.pool_id, p.currency0, p.currency1, p.fee, st.tick, st.sqrt_price_x96::text AS sp,
      t0.symbol AS s0, t0.name AS n0, t0.decimals AS d0, t1.symbol AS s1, t1.name AS n1, t1.decimals AS d1,
      (p0.usd_x36_per_raw * power(10::numeric, COALESCE(t0.decimals, 0)) / 1e36)::float8 AS price0,
      (p1.usd_x36_per_raw * power(10::numeric, COALESCE(t1.decimals, 0)) / 1e36)::float8 AS price1
    FROM pools p
    LEFT JOIN pool_state st ON st.chain_id = p.chain_id AND st.pool_id = p.pool_id
    LEFT JOIN tokens t0 ON t0.chain_id = p.chain_id AND t0.address = p.currency0
    LEFT JOIN tokens t1 ON t1.chain_id = p.chain_id AND t1.address = p.currency1
    LEFT JOIN token_prices p0 ON p0.chain_id = p.chain_id AND p0.token = p.currency0
    LEFT JOIN token_prices p1 ON p1.chain_id = p.chain_id AND p1.token = p.currency1
    WHERE p.chain_id = ${CHAIN_ID} AND p.protocol = 'v3' AND p.currency0 = ANY(${[...new Set(raw.map((r) => r.token0))]}) AND p.currency1 = ANY(${[...new Set(raw.map((r) => r.token1))]})`;
  const byKey = new Map(pools.map((r) => [`${r.currency0}:${r.currency1}:${r.fee}`, r]));
  const positions: Position[] = [];
  raw.forEach((p, i) => {
    const r = byKey.get(`${p.token0}:${p.token1}:${p.fee}`);
    if (!r) return; // pool not indexed yet
    const d0: number | null = r.d0, d1: number | null = r.d1;
    let amount0: number | null = null, amount1: number | null = null;
    if (r.sp !== null && Number(r.sp) > 0 && d0 !== null && d1 !== null) {
      const sp = Number(r.sp) / 2 ** 96, a = sqrtAt(p.lo), b = sqrtAt(p.hi), L = Number(p.liquidity), c = Math.min(Math.max(sp, a), b);
      amount0 = (L * (1 / c - 1 / b)) / 10 ** d0;
      amount1 = (L * (c - a)) / 10 ** d1;
    }
    const f = fees[i];
    const fees0 = f && d0 !== null ? Number(f[0]) / 10 ** d0 : null, fees1 = f && d1 !== null ? Number(f[1]) / 10 ** d1 : null;
    const price0: number | null = d0 === null ? null : r.price0, price1: number | null = d1 === null ? null : r.price1;
    const both = price0 !== null && price1 !== null;
    positions.push({
      protocol: "v3", tokenId: p.id.toString(), poolId: r.pool_id,
      token0: { address: r.currency0, symbol: r.s0, name: r.n0, decimals: d0 },
      token1: { address: r.currency1, symbol: r.s1, name: r.n1, decimals: d1 },
      fee: p.fee, hooks: "0x0000000000000000000000000000000000000000", tickSpacing: 0,
      tickLower: p.lo, tickUpper: p.hi, currentTick: r.tick ?? null,
      inRange: r.tick === null ? null : r.tick >= p.lo && r.tick < p.hi,
      liquidity: p.liquidity.toString(), amount0, amount1, fees0, fees1, price0Usd: price0, price1Usd: price1,
      valueUsd: both && amount0 !== null && amount1 !== null ? amount0 * price0! + amount1 * price1! : null,
      feesUsd: both && fees0 !== null && fees1 !== null ? fees0 * price0! + fees1 * price1! : null,
    });
  });
  return { positions, closed, truncated: count > V3_LIMIT, live: fees.some((f) => f !== null) };
}
const sqrtAt = (tick: number) => 1.0001 ** (tick / 2);

/** Open Uniswap v4 and v3 positions held by `owner` through the two position NFT contracts. Read-only. */
export async function listPositions(owner: string): Promise<PositionsResult | null> {
  const address = owner.trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(address)) return null;
  const sql = await db();
  const [tokens, progress] = await Promise.all([
    sql`SELECT token_id::text AS id FROM positions WHERE chain_id = ${CHAIN_ID} AND owner = ${address} ORDER BY token_id DESC LIMIT ${LIMIT + 1}`,
    sql`SELECT block_number::text AS b FROM derived_progress WHERE chain_id = ${CHAIN_ID} AND name = 'positions'`,
  ]);
  const indexedTo = progress.length ? Number(progress[0].b) : null;
  const ids = tokens.slice(0, LIMIT).map((t) => t.id as string);
  // v3 positions come live from the chain; a failure there must not hide the v4 ones.
  const v3 = await listV3Positions(address as `0x${string}`).catch(() => ({ positions: [] as Position[], closed: 0, truncated: false, live: false }));
  const byValue = (x: Position, y: Position) => (y.valueUsd ?? -1) - (x.valueUsd ?? -1) || Number(BigInt(y.tokenId) - BigInt(x.tokenId));
  if (!ids.length) return { positions: v3.positions.sort(byValue), closed: v3.closed, truncated: v3.truncated, feesLive: v3.live, indexedTo };
  const salts = ids.map((id) => "0x" + BigInt(id).toString(16).padStart(64, "0"));
  const rows = await sql`
    SELECT e.salt, e.pool_id, e.tick_lower, e.tick_upper, sum(e.liquidity_delta)::text AS liquidity,
      p.currency0, p.currency1, p.fee, p.hooks, p.tick_spacing, st.tick, st.sqrt_price_x96::text AS sp,
      t0.symbol AS s0, t0.name AS n0, t0.decimals AS d0, t1.symbol AS s1, t1.name AS n1, t1.decimals AS d1,
      (p0.usd_x36_per_raw * power(10::numeric, COALESCE(t0.decimals, 0)) / 1e36)::float8 AS price0,
      (p1.usd_x36_per_raw * power(10::numeric, COALESCE(t1.decimals, 0)) / 1e36)::float8 AS price1
    FROM pool_events e
    JOIN pools p ON p.chain_id = e.chain_id AND p.pool_id = e.pool_id
    LEFT JOIN pool_state st ON st.chain_id = p.chain_id AND st.pool_id = p.pool_id
    LEFT JOIN tokens t0 ON t0.chain_id = p.chain_id AND t0.address = p.currency0
    LEFT JOIN tokens t1 ON t1.chain_id = p.chain_id AND t1.address = p.currency1
    LEFT JOIN token_prices p0 ON p0.chain_id = p.chain_id AND p0.token = p.currency0
    LEFT JOIN token_prices p1 ON p1.chain_id = p.chain_id AND p1.token = p.currency1
    WHERE e.chain_id = ${CHAIN_ID} AND e.kind = 'modify_liquidity' AND e.sender = ${POSITION_MANAGER} AND e.salt = ANY(${salts})
    GROUP BY e.salt, e.pool_id, e.tick_lower, e.tick_upper, p.currency0, p.currency1, p.fee, p.hooks, p.tick_spacing, st.tick, st.sqrt_price_x96,
      t0.symbol, t0.name, t0.decimals, t1.symbol, t1.name, t1.decimals, p0.usd_x36_per_raw, p1.usd_x36_per_raw`;

  // Ask the chain for each position's live liquidity and fee growth; fall back to indexed values.
  const live = new Map<string, { liquidity: bigint; fees0: bigint; fees1: bigint }>();
  let feesLive = false;
  try {
    const client = rpc();
    const res = await client.multicall({
      multicallAddress: MULTICALL3,
      allowFailure: true,
      contracts: rows.flatMap((r) => [
        { address: STATE_VIEW, abi: stateView, functionName: "getPositionInfo", args: [r.pool_id, POSITION_MANAGER, r.tick_lower, r.tick_upper, r.salt] } as const,
        { address: STATE_VIEW, abi: stateView, functionName: "getFeeGrowthInside", args: [r.pool_id, r.tick_lower, r.tick_upper] } as const,
      ]),
    });
    rows.forEach((r, i) => {
      const info = res[i * 2];
      const growth = res[i * 2 + 1];
      if (info.status !== "success" || growth.status !== "success") return;
      const [liquidity, last0, last1] = info.result as readonly [bigint, bigint, bigint];
      const [g0, g1] = growth.result as readonly [bigint, bigint];
      // Fee growth counters wrap around by design, so subtract modulo 2^256.
      live.set(`${r.salt}:${r.pool_id}:${r.tick_lower}:${r.tick_upper}`, {
        liquidity,
        fees0: (((g0 - last0) & MASK256) * liquidity) / Q128,
        fees1: (((g1 - last1) & MASK256) * liquidity) / Q128,
      });
    });
    feesLive = live.size > 0;
  } catch {
    feesLive = false;
  }

  const positions: Position[] = [];
  let closed = 0;
  for (const r of rows) {
    const key = `${r.salt}:${r.pool_id}:${r.tick_lower}:${r.tick_upper}`;
    const l = live.get(key);
    const liquidity = l ? l.liquidity : BigInt(r.liquidity);
    if (liquidity <= 0n) { closed++; continue; }
    const d0: number | null = r.d0;
    const d1: number | null = r.d1;
    let amount0: number | null = null;
    let amount1: number | null = null;
    if (r.sp !== null && d0 !== null && d1 !== null) {
      const sp = Number(r.sp) / 2 ** 96;
      const a = sqrtAt(r.tick_lower);
      const b = sqrtAt(r.tick_upper);
      const L = Number(liquidity);
      const c = Math.min(Math.max(sp, a), b);
      amount0 = (L * (1 / c - 1 / b)) / 10 ** d0;
      amount1 = (L * (c - a)) / 10 ** d1;
    }
    const fees0 = l && d0 !== null ? Number(l.fees0) / 10 ** d0 : null;
    const fees1 = l && d1 !== null ? Number(l.fees1) / 10 ** d1 : null;
    const price0: number | null = d0 === null ? null : r.price0;
    const price1: number | null = d1 === null ? null : r.price1;
    const both = price0 !== null && price1 !== null;
    positions.push({
      protocol: "v4",
      tokenId: BigInt(r.salt).toString(),
      poolId: r.pool_id,
      token0: { address: r.currency0, symbol: r.s0, name: r.n0, decimals: d0 },
      token1: { address: r.currency1, symbol: r.s1, name: r.n1, decimals: d1 },
      fee: r.fee, hooks: r.hooks, tickSpacing: r.tick_spacing,
      tickLower: r.tick_lower, tickUpper: r.tick_upper,
      currentTick: r.tick ?? null,
      inRange: r.tick === null ? null : r.tick >= r.tick_lower && r.tick < r.tick_upper,
      liquidity: liquidity.toString(),
      amount0, amount1, fees0, fees1, price0Usd: price0, price1Usd: price1,
      valueUsd: both && amount0 !== null && amount1 !== null ? amount0 * price0! + amount1 * price1! : null,
      feesUsd: both && fees0 !== null && fees1 !== null ? fees0 * price0! + fees1 * price1! : null,
    });
  }
  positions.push(...v3.positions);
  positions.sort(byValue);
  return { positions, closed: closed + v3.closed, truncated: tokens.length > LIMIT || v3.truncated, feesLive: feesLive || v3.live, indexedTo };
}
