// Hyperliquid mainnet trading from the browser. Client only.
// The user's wallet signs twice at most: once to allow a trading key (it can trade, it cannot withdraw), and
// once per money movement. Orders are signed by the trading key, which is made in this browser and stays in it.
import { ExchangeClient, HttpTransport, InfoClient } from "@nktkas/hyperliquid";
import { formatPrice, formatSize } from "@nktkas/hyperliquid/utils";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import type { Eth } from "@/lib/terminal/wallet";

export type Hex = `0x${string}`;
const transport = new HttpTransport();
export const info = new InfoClient({ transport });

const KEY = (user: string) => `hylq.perps.key.${user.toLowerCase()}`;
const AGENT_NAME = "HYLQ";
/** Market orders are sent as immediate-or-cancel limits this far through the mark price. */
export const SLIPPAGE = 0.02;
export const HYPE_SYSTEM: Hex = "0x2222222222222222222222222222222222222222";
export const HYPEREVM_HEX = "0x3e7";
export const HYPEREVM_RPC = "https://rpc.hyperliquid.xyz/evm";

/** The user's own wallet, in the shape the SDK signs with. Typed data goes to the wallet as it is. */
function userWallet(eth: Eth, from: Hex) {
  return {
    async signTypedData(p: { domain: Record<string, unknown>; types: Record<string, readonly { name: string; type: string }[]>; primaryType: string; message: Record<string, unknown> }) {
      const EIP712Domain = [{ name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }];
      const data = JSON.stringify({ domain: p.domain, types: { EIP712Domain, ...p.types }, primaryType: p.primaryType, message: p.message }, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
      return (await eth.request({ method: "eth_signTypedData_v4", params: [from, data] })) as Hex;
    },
    async getAddresses() { return [from]; },
    async getChainId() { return Number.parseInt((await eth.request({ method: "eth_chainId" })) as string, 16); },
  };
}
const asUser = (eth: Eth, from: Hex) => new ExchangeClient({ transport, wallet: userWallet(eth, from) });

interface StoredKey { key: Hex; address: Hex }
function storedKey(user: string): StoredKey | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY(user)) ?? "null");
    return v && /^0x[0-9a-f]{64}$/.test(v.key) && /^0x[0-9a-fA-F]{40}$/.test(v.address) ? v : null;
  } catch { return null; }
}

/** True when this browser holds a trading key that Hyperliquid still accepts for this account. */
export async function tradingReady(user: Hex): Promise<boolean> {
  const k = storedKey(user);
  if (!k) return false;
  try {
    const agents = await info.extraAgents({ user });
    return agents.some((a) => a.address.toLowerCase() === k.address.toLowerCase() && (a.validUntil === null || a.validUntil > Date.now()));
  } catch { return false; }
}

/** Makes a fresh trading key in this browser and asks the wallet to allow it. One signature, no gas. */
export async function enableTrading(eth: Eth, from: Hex): Promise<void> {
  const key = generatePrivateKey();
  const address = privateKeyToAccount(key).address;
  await asUser(eth, from).approveAgent({ agentAddress: address, agentName: AGENT_NAME });
  try { localStorage.setItem(KEY(from), JSON.stringify({ key, address })); }
  catch { throw new Error("This browser blocked storage, so the trading key could not be kept."); }
}
export function forgetTrading(user: string) { try { localStorage.removeItem(KEY(user)); } catch { /* private mode */ } }

function trader(user: Hex) {
  const k = storedKey(user);
  if (!k) throw new Error("Enable trading first.");
  return new ExchangeClient({ transport, wallet: privateKeyToAccount(k.key) });
}

export interface Position { coin: string; size: number; entry: number; value: number; pnl: number; roe: number; liq: number | null; leverage: number; cross: boolean; margin: number }
export interface OpenOrder { coin: string; oid: number; side: "buy" | "sell"; px: number; size: number; type: string; trigger: number | null; reduceOnly: boolean; tpsl: boolean }
export interface Account {
  /** Perp account value and what can be used for new margin, in USDC. */
  value: number; free: number;
  spotUsdc: number; spotHype: number;
  positions: Position[]; orders: OpenOrder[];
}

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };

export async function readAccount(user: Hex): Promise<Account> {
  const [ch, spot, orders] = await Promise.all([info.clearinghouseState({ user }), info.spotClearinghouseState({ user }), info.frontendOpenOrders({ user })]);
  const bal = (c: string) => { const b = spot.balances.find((x) => x.coin === c); return b ? n(b.total) - n(b.hold) : 0; };
  return {
    value: n(ch.marginSummary.accountValue), free: n(ch.withdrawable),
    spotUsdc: bal("USDC"), spotHype: bal("HYPE"),
    positions: ch.assetPositions.map(({ position: p }) => ({
      coin: p.coin, size: n(p.szi), entry: n(p.entryPx), value: n(p.positionValue), pnl: n(p.unrealizedPnl), roe: n(p.returnOnEquity),
      liq: p.liquidationPx === null ? null : n(p.liquidationPx), leverage: p.leverage.value, cross: p.leverage.type === "cross", margin: n(p.marginUsed),
    })).filter((p) => p.size !== 0).sort((a, b) => b.value - a.value),
    orders: orders.filter((o) => !o.coin.startsWith("@") && !o.coin.includes("/")).map((o) => ({
      coin: o.coin, oid: o.oid, side: o.side === "B" ? "buy" as const : "sell" as const, px: n(o.limitPx), size: n(o.sz), type: o.orderType,
      trigger: o.isTrigger ? n(o.triggerPx) : null, reduceOnly: o.reduceOnly, tpsl: o.isPositionTpsl || o.isTrigger,
    })),
  };
}

export interface Market { index: number; name: string; szDecimals: number }
/** Hyperliquid answers an order with one status per order; the first error becomes the thrown message. */
function check(res: { response: { data: { statuses: unknown[] } } }): string {
  let filled = "";
  for (const s of res.response.data.statuses) {
    if (s && typeof s === "object") {
      if ("error" in s) throw new Error(String((s as { error: unknown }).error));
      if ("filled" in s) { const f = (s as { filled: { totalSz: string; avgPx: string } }).filled; filled = `Filled ${f.totalSz} at ${f.avgPx}`; }
    }
  }
  return filled || "Order placed";
}

export interface OrderInput {
  market: Market; buy: boolean; size: number; mark: number;
  /** Limit price; left out for a market order. */
  limit?: number; leverage: number; cross: boolean; tp?: number; sl?: number;
}

/** Sets leverage, then sends the order, with its take profit and stop loss attached when given. */
export async function placeOrder(user: Hex, o: OrderInput): Promise<string> {
  const ex = trader(user);
  const { index: a, szDecimals } = o.market;
  const s = formatSize(o.size, szDecimals);
  if (Number(s) <= 0) throw new Error("The size is too small for this market.");
  await ex.updateLeverage({ asset: a, isCross: o.cross, leverage: o.leverage });
  const market = o.limit === undefined;
  const p = formatPrice(market ? o.mark * (o.buy ? 1 + SLIPPAGE : 1 - SLIPPAGE) : o.limit!, szDecimals, "perp");
  const orders: Parameters<typeof ex.order>[0]["orders"] = [{ a, b: o.buy, p, s, r: false, t: { limit: { tif: market ? "Ioc" : "Gtc" } } }];
  const trig = (px: number, tpsl: "tp" | "sl") => orders.push({ a, b: !o.buy, p: formatPrice(px * (o.buy ? 1 - SLIPPAGE : 1 + SLIPPAGE), szDecimals, "perp"), s, r: true, t: { trigger: { isMarket: true, triggerPx: formatPrice(px, szDecimals, "perp"), tpsl } } });
  if (o.tp) trig(o.tp, "tp");
  if (o.sl) trig(o.sl, "sl");
  return check(await ex.order({ orders, grouping: orders.length > 1 ? "normalTpsl" : "na" }));
}

/** Closes a share of a position at market, reduce only. */
export async function closePosition(user: Hex, market: Market, p: Position, mark: number, share = 1): Promise<string> {
  const buy = p.size < 0;
  const s = formatSize(Math.abs(p.size) * share, market.szDecimals);
  return check(await trader(user).order({ orders: [{ a: market.index, b: buy, p: formatPrice(mark * (buy ? 1 + SLIPPAGE : 1 - SLIPPAGE), market.szDecimals, "perp"), s, r: true, t: { limit: { tif: "Ioc" } } }], grouping: "na" }));
}

/** Take profit or stop loss for the whole of an open position. */
export async function setPositionTrigger(user: Hex, market: Market, p: Position, px: number, tpsl: "tp" | "sl"): Promise<string> {
  const buy = p.size < 0;
  return check(await trader(user).order({
    orders: [{ a: market.index, b: buy, p: formatPrice(px * (buy ? 1 + SLIPPAGE : 1 - SLIPPAGE), market.szDecimals, "perp"), s: formatSize(Math.abs(p.size), market.szDecimals), r: true, t: { trigger: { isMarket: true, triggerPx: formatPrice(px, market.szDecimals, "perp"), tpsl } } }],
    grouping: "positionTpsl",
  }));
}

export async function cancelOrder(user: Hex, market: Market, oid: number): Promise<void> {
  await trader(user).cancel({ cancels: [{ a: market.index, o: oid }] });
}

/** Sells spot HYPE for USDC on Hyperliquid at market. Returns what Hyperliquid answered. */
export async function sellHype(user: Hex, amount: number): Promise<string> {
  const [meta, ctxs] = await info.spotMetaAndAssetCtxs();
  const hype = meta.tokens.find((t) => t.name === "HYPE"), usdc = meta.tokens.find((t) => t.name === "USDC");
  const pair = hype && usdc ? meta.universe.find((u) => u.tokens[0] === hype.index && u.tokens[1] === usdc.index) : undefined;
  if (!hype || !pair) throw new Error("The HYPE/USDC market was not found on Hyperliquid.");
  const ctx = ctxs.find((c) => c.coin === pair.name);
  const mid = n(ctx?.midPx ?? ctx?.markPx);
  if (mid <= 0) throw new Error("No price for HYPE/USDC just now.");
  const s = formatSize(amount, hype.szDecimals);
  if (Number(s) * mid < 10) throw new Error("Hyperliquid needs at least $10 per order.");
  return check(await trader(user).order({ orders: [{ a: 10000 + pair.index, b: false, p: formatPrice(mid * (1 - SLIPPAGE), hype.szDecimals, "spot"), s, r: false, t: { limit: { tif: "Ioc" } } }], grouping: "na" }));
}

/** Moves USDC between the spot balance and the perp balance. The wallet signs; no gas. */
export async function moveUsdc(eth: Eth, from: Hex, amount: number, toPerp: boolean): Promise<void> {
  await asUser(eth, from).usdClassTransfer({ amount: String(Math.floor(amount * 100) / 100), toPerp });
}

/** HYPE the address holds on HyperEVM, the chain Hyperliquid's bridge from Elysium pays out on. */
export async function hyperEvmHype(user: Hex): Promise<number> {
  const res = await fetch(HYPEREVM_RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_getBalance", params: [user, "latest"] }) });
  const d = (await res.json()) as { result?: string };
  return d.result ? Number(BigInt(d.result) / 10n ** 10n) / 1e8 : 0;
}

/** Sends HYPE from HyperEVM to the same address on Hyperliquid. A normal transfer the wallet signs on HyperEVM. */
export async function depositHype(eth: Eth, from: Hex, amount: number): Promise<Hex> {
  // Hyperliquid counts HYPE in 8 decimals; anything finer would be lost, so the amount is cut to 8.
  const wei = BigInt(Math.floor(amount * 1e8)) * 10n ** 10n;
  if (wei <= 0n) throw new Error("Enter an amount.");
  if (((await eth.request({ method: "eth_chainId" })) as string).toLowerCase() !== HYPEREVM_HEX) {
    try { await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: HYPEREVM_HEX }] }); }
    catch (e) {
      if ((e as { code?: number })?.code !== 4902) throw new Error("Switch the wallet to HyperEVM and try again.");
      await eth.request({ method: "wallet_addEthereumChain", params: [{ chainId: HYPEREVM_HEX, chainName: "HyperEVM", nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 }, rpcUrls: [HYPEREVM_RPC] }] });
    }
  }
  return (await eth.request({ method: "eth_sendTransaction", params: [{ from, to: HYPE_SYSTEM, value: "0x" + wei.toString(16) }] })) as Hex;
}

/** A message fit to show for anything the wallet or Hyperliquid throws. */
export function reason(e: unknown): string {
  const any = e as { code?: number; shortMessage?: string; message?: string; cause?: { code?: number; message?: string } };
  if (any?.code === 4001 || any?.cause?.code === 4001 || /reject|denied|cancel/i.test(any?.message ?? "")) return "Cancelled in the wallet.";
  const m = String(any?.shortMessage ?? any?.message ?? e).replace(/^.*?:\s(?=[A-Z])/, "");
  if (/does not exist|must deposit/i.test(m)) return "This account has no funds on Hyperliquid yet. Fund it first.";
  return m.length > 180 ? m.slice(0, 177) + "..." : m;
}
