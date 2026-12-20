// Price a token straight from the chain, without the database: finds the HYPE/USDC pools and the
// token's own pools from Initialize logs, reads their current state from StateView and runs the
// same pricing rules the indexer uses. A diagnostic and a cross-check for token_prices.
// Usage: RPC_URL=... [RPC_AUTHORIZATION=...] [START_BLOCK=...] npm run price-live -- <token address>
import { parseAbiItem } from 'viem';
import { stateViewAbi } from './abi.js';
import { ELYSIUM } from './chain.js';
import { computePrices, formatUsdPerToken, virtualReserves, type PricedPool } from './pricing.js';
import { makeClient } from './rpc.js';
import type { Hex } from './types.js';

const ZERO = '0x0000000000000000000000000000000000000000' as Hex;
const token = process.argv[2]?.toLowerCase() as Hex | undefined;
if (!token || !/^0x[0-9a-f]{40}$/.test(token)) throw new Error('Pass a token address');
const url = process.env.RPC_URL;
if (!url) throw new Error('Missing environment variable RPC_URL');
const client = makeClient({ url, authorization: process.env.RPC_AUTHORIZATION });
const fromBlock = BigInt(process.env.START_BLOCK ?? '256083'); // PoolManager deployment block

const initialize = parseAbiItem(
  'event Initialize(bytes32 indexed id, address indexed currency0, address indexed currency1, uint24 fee, int24 tickSpacing, address hooks, uint160 sqrtPriceX96, int24 tick)',
);
const pairs: [Hex | undefined, Hex | undefined][] = [
  [ZERO, ELYSIUM.usdc], [ELYSIUM.whype, ELYSIUM.usdc], [ELYSIUM.usdc, ELYSIUM.whype],
  [token, undefined], [undefined, token],
];
const found = new Map<Hex, { currency0: Hex; currency1: Hex; hooks: Hex }>();
for (const [currency0, currency1] of pairs) {
  const logs = await client.getLogs({
    address: ELYSIUM.poolManager, event: initialize, args: { currency0, currency1 }, fromBlock, toBlock: 'latest',
  });
  if (process.env.VERBOSE) console.log(`pair ${currency0 ?? '*'} / ${currency1 ?? '*'}: ${logs.length} pools`);
  for (const l of logs) found.set(l.args.id!, { currency0: l.args.currency0!, currency1: l.args.currency1!, hooks: l.args.hooks! });
}

const ids = [...found.keys()];
const block = await client.getBlockNumber();
const calls = await client.multicall({
  multicallAddress: ELYSIUM.multicall3, blockNumber: block, allowFailure: false,
  contracts: ids.flatMap((id) => [
    { address: ELYSIUM.stateView, abi: stateViewAbi, functionName: 'getSlot0', args: [id] } as const,
    { address: ELYSIUM.stateView, abi: stateViewAbi, functionName: 'getLiquidity', args: [id] } as const,
  ]),
});
const pools: PricedPool[] = ids.map((poolId, i) => ({
  poolId, ...found.get(poolId)!,
  sqrtPriceX96: (calls[2 * i] as readonly [bigint, number, number, number])[0],
  liquidity: calls[2 * i + 1] as bigint,
}));

const prices = computePrices(pools, { usdc: ELYSIUM.usdc, usdcDecimals: 6, hype: [ZERO, ELYSIUM.whype], minDepthUsd: 1000n });
const decimals = token === ZERO ? 18 : await client.readContract({
  address: token, abi: [{ type: 'function', name: 'decimals', stateMutability: 'view', inputs: [], outputs: [{ type: 'uint8' }] }], functionName: 'decimals',
});

console.log(`block ${block}, ${pools.length} pools read`);
const hype = prices.get(ZERO);
console.log(hype ? `HYPE  ${formatUsdPerToken(hype.usdX36PerRaw, 18, 6)} USD  (pool ${hype.sourcePool})` : 'HYPE  no price: no HYPE/USDC pool is deep enough');
const p = prices.get(token);
if (p) {
  const src = pools.find((x) => x.poolId === p.sourcePool);
  const r = src ? virtualReserves(src) : null;
  console.log(`token ${formatUsdPerToken(p.usdX36PerRaw, decimals)} USD  (pool ${p.sourcePool})`);
  if (src && r) console.log(`      in-range virtual reserves of that pool: ${r.reserve0} / ${r.reserve1} raw units`);
} else console.log('token no price: no pool against USDC or HYPE is deep enough');
