import { ELYSIUM } from './chain.js';

function req(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

export function loadConfig() {
  return {
    chainId: ELYSIUM.chainId,
    rpcUrl: req('RPC_URL'),
    rpcAuthorization: process.env.RPC_AUTHORIZATION,
    databaseUrl: req('DATABASE_URL'),
    // First block to index when the database is empty. Uniswap v4 went live on Elysium on 2026-11-11;
    // set this to the PoolManager's deployment block for a full backfill.
    startBlock: BigInt(req('START_BLOCK')),
    logRange: BigInt(process.env.LOG_RANGE ?? '10'),
    reorgDepth: Number(process.env.REORG_DEPTH ?? '256'),
    pollMs: Number(process.env.POLL_MS ?? '2000'),
  };
}
