// Live checks that the RPC is Elysium mainnet and the Uniswap v4 contracts are the ones we expect.
// Usage: RPC_URL=... [RPC_AUTHORIZATION="Bearer ..."] npm run verify-chain
import { positionManagerAbi, stateViewAbi } from './abi.js';
import { ELYSIUM } from './chain.js';
import { makeClient } from './rpc.js';

const url = process.env.RPC_URL;
if (!url) throw new Error('Missing environment variable RPC_URL');
const client = makeClient({ url, authorization: process.env.RPC_AUTHORIZATION });

let failed = false;
const check = (name: string, ok: boolean, detail: string) => {
  if (!ok) failed = true;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}: ${detail}`);
};
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

const chainId = await client.getChainId();
check('chain id', chainId === ELYSIUM.chainId, String(chainId));

for (const [name, address] of [
  ['PoolManager', ELYSIUM.poolManager],
  ['PositionManager', ELYSIUM.positionManager],
  ['StateView', ELYSIUM.stateView],
] as const) {
  const code = await client.getCode({ address });
  check(`${name} has code`, !!code && code !== '0x', `${code ? (code.length - 2) / 2 : 0} bytes`);
}

const posmPm = await client.readContract({ address: ELYSIUM.positionManager, abi: positionManagerAbi, functionName: 'poolManager' });
check('PositionManager.poolManager()', same(posmPm, ELYSIUM.poolManager), posmPm);
const svPm = await client.readContract({ address: ELYSIUM.stateView, abi: stateViewAbi, functionName: 'poolManager' });
check('StateView.poolManager()', same(svPm, ELYSIUM.poolManager), svPm);
const weth9 = await client.readContract({ address: ELYSIUM.positionManager, abi: positionManagerAbi, functionName: 'WETH9' });
check('PositionManager.WETH9() is WHYPE', same(weth9, ELYSIUM.whype), weth9);

const latest = await client.getBlock({ blockTag: 'latest' });
const finalized = await client.getBlock({ blockTag: 'finalized' });
console.log(`INFO  latest ${latest.number}, finalized ${finalized.number} (${latest.number - finalized.number} blocks, ${latest.timestamp - finalized.timestamp} s behind)`);

process.exit(failed ? 1 : 0);
