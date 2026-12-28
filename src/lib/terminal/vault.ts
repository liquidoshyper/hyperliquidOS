import "server-only";
import { createPublicClient, http, parseAbi, type Abi } from "viem";
import artifact from "./vault-artifact.json";
import listed from "./vaults.json";
import { holdsRetired } from "./tokenomics";
import { getPool, type TokenRef } from "./data";
import { fromRaw } from "./format";
import { vaultFactory } from "./platform";
import { poolFeeAprs } from "./portfolio";
import { POSITION_MANAGER, STATE_VIEW } from "./vault-shared";

const MULTICALL3 = "0xcA11bde05977b3631167028862bE2a173976CA11";
const abi = artifact.abi as Abi;
const factoryAbi = parseAbi(["function vaultOf(bytes32 poolId) view returns (address)", "function vaultCount() view returns (uint256)", "function allVaults(uint256 index) view returns (address)"]);
const ADDRESS = /^0x[0-9a-f]{40}$/;

/** Vaults shown on the Vaults page: addresses of deployed HylqVault contracts, lower case. */
export const LISTED_VAULTS: string[] = (listed as string[]).map((a) => a.toLowerCase()).filter((a) => ADDRESS.test(a));

export interface VaultInfo {
  address: string;
  listed: boolean;
  /** The pool's hook contract, or the zero address. Factory vaults can sit on hook pools. */
  hooks: string;
  name: string;
  symbol: string;
  poolId: string;
  token0: TokenRef;
  token1: TokenRef;
  fee: number;
  tickSpacing: number;
  tickLower: number;
  tickUpper: number;
  feeBps: number;
  feeRecipient: string;
  /** Raw integers as decimal strings. */
  totalSupply: string;
  ownerShares: string | null;
  /** Whole tokens held for shareholders: the position at the current price plus idle balances. */
  amount0: number | null;
  amount1: number | null;
  owed0: number | null;
  owed1: number | null;
  price0Usd: number | null;
  price1Usd: number | null;
  tvlUsd: number | null;
  /** Fees of the pool over 24 hours, annualised against its TVL. Null when the pool has no fee figure. */
  poolFeeApr: number | null;
}

function rpc() {
  const url = process.env.ELYSIUM_RPC_URL || "https://rpc.elysium.kinetiq.xyz";
  const auth = process.env.ELYSIUM_RPC_AUTHORIZATION;
  return createPublicClient({ transport: http(url, { timeout: 6000, retryCount: 1, fetchOptions: auth ? { headers: { Authorization: auth } } : undefined }) });
}

/**
 * True when `code` is the HylqVault this repository compiles: identical runtime bytes once the slots
 * the constructor fills in (pool, fee rate, recipient, ...) are blanked out on both sides.
 */
export function isVaultCode(code: string | undefined): boolean {
  const want = artifact.runtime.slice(2).split(""), got = (code ?? "").slice(2).toLowerCase().split("");
  if (got.length !== want.length || got.length === 0) return false;
  for (const [start, length] of artifact.immutables as number[][]) for (let i = start * 2; i < (start + length) * 2; i++) want[i] = got[i] = "0";
  return want.join("") === got.join("");
}

/**
 * Reads a vault from the chain. Null when the address does not run the HylqVault code, or was set up
 * around contracts other than Uniswap's PositionManager and StateView, or the chain could not be asked.
 */
export async function getVault(address: string, owner?: string): Promise<VaultInfo | null> {
  const a = address.toLowerCase();
  if (!ADDRESS.test(a)) return null;
  const client = rpc();
  try {
    // Two ways to be a HYLQ vault: run the first vault's exact code, or have been created by the factory.
    const direct = isVaultCode(await client.getCode({ address: a as `0x${string}` }));
    const factory = vaultFactory();
    if (!direct && !factory) return null;
    const call = (functionName: string, args: unknown[] = []) => ({ address: a as `0x${string}`, abi, functionName, args });
    const names = ["positionManager", "stateView", "name", "symbol", "poolId", "fee", "tickSpacing", "tickLower", "tickUpper", "feeBps", "feeRecipient", "totalSupply", "totalAmounts", "owed0", "owed1"];
    const res = await client.multicall({ multicallAddress: MULTICALL3, allowFailure: true, contracts: [...names.map((n) => call(n)), ...(owner && ADDRESS.test(owner) ? [call("balanceOf", [owner])] : [])] });
    const r: Record<string, unknown> = {};
    names.forEach((n, i) => { r[n] = res[i].status === "success" ? res[i].result : undefined; });
    if (String(r.positionManager).toLowerCase() !== POSITION_MANAGER.toLowerCase() || String(r.stateView).toLowerCase() !== STATE_VIEW.toLowerCase()) return null;
    const poolId = String(r.poolId).toLowerCase();
    if (!direct) {
      if (!/^0x[0-9a-f]{64}$/.test(poolId)) return null;
      const made = await client.readContract({ address: factory!, abi: factoryAbi, functionName: "vaultOf", args: [poolId as `0x${string}`] });
      if (made.toLowerCase() !== a) return null;
    }
    const pool = await getPool(poolId);
    if (!pool) return null;
    const total = r.totalAmounts as readonly [bigint, bigint] | undefined;
    const amount0 = total ? fromRaw(total[0].toString(), pool.token0.decimals) : null;
    const amount1 = total ? fromRaw(total[1].toString(), pool.token1.decimals) : null;
    const tvlUsd = amount0 != null && amount1 != null && pool.price0Usd != null && pool.price1Usd != null ? amount0 * pool.price0Usd + amount1 * pool.price1Usd : null;
    const aprs = await poolFeeAprs([poolId]).catch(() => new Map<string, number>());
    const mine = res[names.length];
    return {
      address: a, listed: LISTED_VAULTS.includes(a), hooks: pool.hooks, name: String(r.name ?? "HYLQ Vault"), symbol: String(r.symbol ?? ""), poolId,
      token0: pool.token0, token1: pool.token1, fee: Number(r.fee), tickSpacing: Number(r.tickSpacing), tickLower: Number(r.tickLower), tickUpper: Number(r.tickUpper),
      feeBps: Number(r.feeBps), feeRecipient: String(r.feeRecipient).toLowerCase(), totalSupply: String(r.totalSupply ?? 0n),
      ownerShares: mine?.status === "success" ? String(mine.result) : null,
      amount0, amount1, owed0: r.owed0 != null ? fromRaw(String(r.owed0), pool.token0.decimals) : null, owed1: r.owed1 != null ? fromRaw(String(r.owed1), pool.token1.decimals) : null,
      price0Usd: pool.price0Usd, price1Usd: pool.price1Usd, tvlUsd, poolFeeApr: aprs.get(poolId) ?? null,
    };
  } catch { return null; }
}

/** Vault of a pool as the factory knows it, or null when there is none (or no factory yet). */
export async function factoryVaultOf(poolId: string): Promise<string | null> {
  const factory = vaultFactory();
  if (!factory || !/^0x[0-9a-f]{64}$/.test(poolId)) return null;
  try {
    const v = (await rpc().readContract({ address: factory, abi: factoryAbi, functionName: "vaultOf", args: [poolId as `0x${string}`] })).toLowerCase();
    return /^0x0{40}$/.test(v) ? null : v;
  } catch { return null; }
}

/** The listed vaults plus the newest vaults the factory has created (up to 40). */
export async function listVaults(): Promise<VaultInfo[]> {
  const addrs = [...LISTED_VAULTS];
  const factory = vaultFactory();
  if (factory) {
    try {
      const client = rpc();
      const count = Number(await client.readContract({ address: factory, abi: factoryAbi, functionName: "vaultCount" }));
      const idx = Array.from({ length: Math.min(count, 40) }, (_, i) => BigInt(count - 1 - i));
      const res = await client.multicall({ multicallAddress: MULTICALL3, allowFailure: true, contracts: idx.map((i) => ({ address: factory, abi: factoryAbi, functionName: "allVaults" as const, args: [i] as const })) });
      for (const r of res) if (r.status === "success" && !addrs.includes(r.result.toLowerCase())) addrs.push(r.result.toLowerCase());
    } catch { /* the listed vaults still show */ }
  }
  // Vaults on a pool of the retired HYLQ token are not listed; their own page still opens, so a depositor can withdraw.
  return (await Promise.all(addrs.map((a) => getVault(a)))).filter((v): v is VaultInfo => v !== null && !holdsRetired(v.token0.address, v.token1.address));
}
