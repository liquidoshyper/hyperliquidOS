"use client";
// One shared view of the connected account on Hyperliquid, for every Perps component on the page.
import { useEffect, useSyncExternalStore } from "react";
import { saved, session } from "@/lib/terminal/wallet";
import { info, readAccount, tradingReady, type Account, type Hex, type Market } from "./hl";

export interface PerpsState { user: Hex | null; account: Account | null; ready: boolean; loaded: boolean; markets: Record<string, Market>; mids: Record<string, number> }
let state: PerpsState = { user: null, account: null, ready: false, loaded: false, markets: {}, mids: {} };
const subs = new Set<() => void>();
const set = (p: Partial<PerpsState>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
let timer: number | undefined, busy = false;

export async function refresh(): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    const user = (state.user ?? (saved()?.address as Hex | undefined) ?? null);
    if (!Object.keys(state.markets).length) {
      const meta = await info.meta();
      const markets: Record<string, Market> = {};
      meta.universe.forEach((u, index) => { markets[u.name] = { index, name: u.name, szDecimals: u.szDecimals }; });
      set({ markets });
    }
    if (!user) { set({ user: null, account: null, ready: false, loaded: true }); return; }
    const [account, ready] = await Promise.all([readAccount(user), tradingReady(user)]);
    const mids: Record<string, number> = { ...state.mids };
    if (account.positions.length) { const all = await info.allMids(); for (const p of account.positions) mids[p.coin] = Number(all[p.coin]) || mids[p.coin]; }
    set({ user, account, ready, loaded: true, mids });
  } catch { set({ loaded: true }); }
  finally { busy = false; }
}

/** Asks the wallet for its address and makes it the Perps account. */
export async function connect(): Promise<{ eth: Awaited<ReturnType<typeof session>>["eth"]; from: Hex }> {
  const s = await session();
  if (s.from !== state.user) { set({ user: s.from, account: null, ready: false, loaded: false }); void refresh(); }
  return s;
}
export function setMid(coin: string, px: number) { if (px > 0 && state.mids[coin] !== px) set({ mids: { ...state.mids, [coin]: px } }); }

function subscribe(f: () => void) {
  subs.add(f);
  if (subs.size === 1) {
    void refresh();
    timer = window.setInterval(() => { if (document.visibilityState === "visible") void refresh(); }, 5000);
    window.addEventListener("storage", onStorage); window.addEventListener("focus", onStorage);
  }
  return () => {
    subs.delete(f);
    if (!subs.size) { window.clearInterval(timer); window.removeEventListener("storage", onStorage); window.removeEventListener("focus", onStorage); }
  };
}
function onStorage() {
  const a = (saved()?.address as Hex | undefined) ?? null;
  if (a && a !== state.user) { set({ user: a, account: null, ready: false, loaded: false }); void refresh(); }
}
const server: PerpsState = { user: null, account: null, ready: false, loaded: false, markets: {}, mids: {} };
export function usePerps(): PerpsState {
  const s = useSyncExternalStore(subscribe, () => state, () => server);
  useEffect(() => { onStorage(); }, []);
  return s;
}
export const usd = (v: number, d?: number) => (v < 0 ? "-$" : "$") + Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: d ?? (Math.abs(v) >= 100 ? 2 : Math.abs(v) >= 1 ? 4 : 6), minimumFractionDigits: d !== undefined ? d : 0 });
