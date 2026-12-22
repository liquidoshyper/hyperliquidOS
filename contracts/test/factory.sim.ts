// Simulation test for HylqVaultFactory + HylqVaultV2 on Elysium: one vault on the hook-free HYPE/USDC pool and
// one on the HYPE/HYLQ launchpad pool (dynamic fee, with a hook). Nothing is sent; all steps run in eth_simulateV1.
// Run: RPC_URL=<Elysium RPC> [RPC_AUTHORIZATION="Bearer <key>"] npx tsx test/factory.sim.ts
import { readFileSync } from "node:fs";
import { decodeFunctionResult, encodeDeployData, encodeFunctionData, getContractAddress, parseAbi, type Hex } from "viem";
import { amountsForLiquidity, erc20Abi, liquidityForAmounts, PERMIT2, STATE_VIEW, stateViewAbi, buildApprovals } from "../../src/lib/terminal/liquidity-tx";
import { buildSwap, UNIVERSAL_ROUTER } from "../../src/lib/terminal/swap-tx";

const url = process.env.RPC_URL;
if (!url) throw new Error("Set RPC_URL to an Elysium RPC endpoint.");
const headers: Record<string, string> = { "content-type": "application/json" };
if (process.env.RPC_AUTHORIZATION) headers.Authorization = process.env.RPC_AUTHORIZATION;
const rpc = async (method: string, params: unknown[]) => {
  const r = await (await fetch(url, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) })).json();
  if (r.error) throw new Error(`${method}: ${JSON.stringify(r.error).slice(0, 400)}`);
  return r.result;
};
const hx = (v: bigint) => `0x${v.toString(16)}`;
const load = (n: string) => JSON.parse(readFileSync(new URL(`../out/${n}.json`, import.meta.url), "utf8")) as { abi: any[]; bytecode: Hex };
const F = load("HylqVaultFactory"), V = load("HylqVaultV2");

const POSM = "0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518", Z = "0x0000000000000000000000000000000000000000" as Hex;
const USDC = "0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65" as Hex, HYLQ = "0x21b49410d4d57b2dd4bac12742566946d4bbda08" as Hex;
const kA = { currency0: Z, currency1: USDC, fee: 3000, tickSpacing: 60, hooks: Z };
const kB = { currency0: Z, currency1: HYLQ, fee: 0x800000, tickSpacing: 200, hooks: "0x6b1216A40B65c83e9c9e18a562C446697B8cf8EC" as Hex };
const idA = "0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc" as Hex, idB = "0x0db7e0f143e646af6711173d3f2343f8634b0f4054b0fd5bbb9598d9085b3d60" as Hex;
const alice = "0x00000000000000000000000000000000000a11ce" as Hex, bob = "0x00000000000000000000000000000000000b0b00" as Hex, carol = "0x0000000000000000000000000000000000ca4a01" as Hex, T = "0x000000000000000000000000000000000007ea50" as Hex;
const factory = getContractAddress({ from: alice, nonce: 0n });
const dl = BigInt(Math.floor(Date.now() / 1000) + 3600), exp = Number(dl), E = 10n ** 18n;
const tx = (from: Hex, to: Hex | undefined, data: Hex, value = 0n) => ({ from, ...(to ? { to } : {}), data, value: hx(value) });
const t = (x: { to: Hex; data: Hex; value: bigint }, from: Hex) => tx(from, x.to, x.data, x.value);
const f = (fn: string, args: unknown[] = []) => encodeFunctionData({ abi: F.abi, functionName: fn, args });
const v = (fn: string, args: unknown[] = []) => encodeFunctionData({ abi: V.abi, functionName: fn, args });
const outV = (fn: string, data: Hex) => decodeFunctionResult({ abi: V.abi, functionName: fn, data }) as any;
const mc = parseAbi(["function getEthBalance(address) view returns (uint256)"]);
const bal = (tok: Hex, who: Hex) => tok === Z ? tx(who, "0xcA11bde05977b3631167028862bE2a173976CA11", encodeFunctionData({ abi: mc, functionName: "getEthBalance", args: [who] })) : tx(who, tok, encodeFunctionData({ abi: erc20Abi, functionName: "balanceOf", args: [who] }));
const rich = { balance: hx(100n * E), nonce: "0x0" };
const sim = async (calls: any[]) => (await rpc("eth_simulateV1", [{ blockStateCalls: [{ stateOverrides: { [alice]: rich, [bob]: rich, [carol]: rich }, calls }], validation: false }, "latest"]))[0].calls as { status: string; returnData: Hex }[];

const deploy = tx(alice, undefined, encodeDeployData({ abi: F.abi, bytecode: F.bytecode, args: [POSM, STATE_VIEW, PERMIT2, T, 1000] }));
// Pass 1: learn the two vault addresses (CREATE2, so they are the same in pass 2).
const p1 = await sim([deploy, tx(bob, factory, f("createVault", [kA])), tx(carol, factory, f("createVault", [kB]))]);
if (p1.some((c) => c.status !== "0x1")) throw new Error("setup failed: " + p1.map((c) => c.status + c.returnData.slice(0, 20)).join(" "));
const vA = ("0x" + p1[1].returnData.slice(26)) as Hex, vB = ("0x" + p1[2].returnData.slice(26)) as Hex;

const slot = async (id: Hex) => decodeFunctionResult({ abi: stateViewAbi, functionName: "getSlot0", data: await rpc("eth_call", [{ to: STATE_VIEW, data: encodeFunctionData({ abi: stateViewAbi, functionName: "getSlot0", args: [id] }) }, "latest"]) })[0];
const sA = await slot(idA), sB = await slot(idB);
const LA = 887220, LB = 887200;
const liqA = liquidityForAmounts(sA, -LA, LA, E, 1n << 100n), needA = amountsForLiquidity(sA, -LA, LA, liqA);
const liqA2 = liqA / 3n, needA2 = amountsForLiquidity(sA, -LA, LA, liqA2);
const liqB = liquidityForAmounts(sB, -LB, LB, E / 50n, 1n << 120n), needB = amountsForLiquidity(sB, -LB, LB, liqB);
const room = (x: bigint, pct = 102n) => (x * pct) / 100n + 2n;
const swap = (k: typeof kA, zeroForOne: boolean, amt: bigint) => buildSwap({ key: k, zeroForOne, amountIn: amt, minOut: 0n, deadline: dl });
const ap = (tok: Hex) => buildApprovals(tok, 1n << 150n, exp, UNIVERSAL_ROUTER);
const approve = (tok: Hex, spender: Hex) => encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [spender, 1n << 200n] });

const steps: [string, any, "ok" | "revert"][] = [
  ["deploy factory", deploy, "ok"],
  ["factory refuses a fee above 20%", tx(bob, undefined, encodeDeployData({ abi: F.abi, bytecode: F.bytecode, args: [POSM, STATE_VIEW, PERMIT2, T, 2001] })), "revert"],
  ["anyone (bob) creates the HYPE/USDC vault", tx(bob, factory, f("createVault", [kA])), "ok"],
  ["a second vault for the same pool is refused", tx(carol, factory, f("createVault", [kA])), "revert"],
  ["a pool that does not exist is refused", tx(carol, factory, f("createVault", [{ ...kA, fee: 3001 }])), "revert"],
  ["anyone (carol) creates the HYPE/HYLQ hook-pool vault", tx(carol, factory, f("createVault", [kB])), "ok"],
  ["vaultOf A", tx(carol, factory, f("vaultOf", [idA])), "ok"], ["vaultOf B", tx(carol, factory, f("vaultOf", [idB])), "ok"], ["count", tx(carol, factory, f("vaultCount")), "ok"],
  ["A recipient", tx(carol, vA, v("feeRecipient")), "ok"], ["B recipient", tx(carol, vB, v("feeRecipient")), "ok"], ["B hooks", tx(carol, vB, v("hooks")), "ok"], ["B bps", tx(carol, vB, v("feeBps")), "ok"],
  // ---- vault A: HYPE/USDC
  ["alice buys USDC", t(swap(kA, true, 3n * E), alice), "ok"], ["bob buys USDC", t(swap(kA, true, 2n * E), bob), "ok"],
  ["alice approves A", tx(alice, USDC, approve(USDC, vA)), "ok"], ["bob approves A", tx(bob, USDC, approve(USDC, vA)), "ok"],
  ["A: alice deposits", tx(alice, vA, v("deposit", [liqA, room(needA.amount0), room(needA.amount1), alice, dl]), room(needA.amount0)), "ok"],
  ["A: bob deposits", tx(bob, vA, v("deposit", [liqA2, room(needA2.amount0), room(needA2.amount1), bob, dl]), room(needA2.amount0)), "ok"],
  ["carol approves router USDC", t(ap(USDC).erc20, carol), "ok"], ["carol permit2 USDC", t(ap(USDC).permit2, carol), "ok"],
  ["carol buys USDC", t(swap(kA, true, 20n * E), carol), "ok"], ["carol sells USDC", t(swap(kA, false, 1200_000000n), carol), "ok"],
  ["T hype 0", bal(Z, T), "ok"], ["T usdc 0", bal(USDC, T), "ok"],
  ["A: compound", tx(carol, vA, v("compound")), "ok"], ["A owed0", tx(carol, vA, v("owed0")), "ok"], ["A owed1", tx(carol, vA, v("owed1")), "ok"],
  ["A: platform share paid out (called by carol)", tx(carol, vA, v("claimPlatformFees")), "ok"],
  ["T hype 1", bal(Z, T), "ok"], ["T usdc 1", bal(USDC, T), "ok"],
  ["A: bob cannot take alice's shares", tx(bob, vA, v("withdraw", [liqA, 0n, 0n, bob, dl])), "revert"],
  ["A: alice withdraws all", tx(alice, vA, v("withdraw", [liqA - 1000n, 0n, 0n, alice, dl])), "ok"],
  ["A: bob withdraws all", tx(bob, vA, v("withdraw", [liqA2, 0n, 0n, bob, dl])), "ok"],
  ["A supply", tx(carol, vA, v("totalSupply")), "ok"], ["A hype left", bal(Z, vA), "ok"], ["A usdc left", bal(USDC, vA), "ok"],
  // ---- vault B: HYPE/HYLQ with the launchpad hook
  ["alice buys HYLQ", t(swap(kB, true, E / 5n), alice), "ok"], ["alice approves B", tx(alice, HYLQ, approve(HYLQ, vB)), "ok"],
  ["alice hylq 0", bal(HYLQ, alice), "ok"], ["alice hype 0", bal(Z, alice), "ok"],
  ["B: alice deposits", tx(alice, vB, v("deposit", [liqB, room(needB.amount0, 160n), room(needB.amount1, 160n), alice, dl]), room(needB.amount0, 160n)), "ok"],
  ["alice hylq 1", bal(HYLQ, alice), "ok"], ["alice hype 1", bal(Z, alice), "ok"],
  ["B liquidity", tx(carol, vB, v("positionLiquidity")), "ok"],
  ["carol buys HYLQ", t(swap(kB, true, E / 2n), carol), "ok"], ["carol approves router HYLQ", t(ap(HYLQ).erc20, carol), "ok"], ["carol permit2 HYLQ", t(ap(HYLQ).permit2, carol), "ok"],
  ["carol hylq", bal(HYLQ, carol), "ok"],
  ["T hylq 0", bal(HYLQ, T), "ok"], ["T hype 2", bal(Z, T), "ok"],
  ["B: compound", tx(carol, vB, v("compound")), "ok"], ["B owed0", tx(carol, vB, v("owed0")), "ok"], ["B owed1", tx(carol, vB, v("owed1")), "ok"],
  ["B: platform share paid out", tx(carol, vB, v("claimPlatformFees")), "ok"],
  ["T hylq 1", bal(HYLQ, T), "ok"], ["T hype 3", bal(Z, T), "ok"],
  ["B: alice withdraws all", tx(alice, vB, v("withdraw", [liqB - 1000n, 0n, 0n, alice, dl])), "ok"],
  ["alice hylq 2", bal(HYLQ, alice), "ok"], ["alice hype 2", bal(Z, alice), "ok"],
  ["B supply", tx(carol, vB, v("totalSupply")), "ok"], ["B liquidity end", tx(carol, vB, v("positionLiquidity")), "ok"], ["B hype left", bal(Z, vB), "ok"], ["B hylq left", bal(HYLQ, vB), "ok"],
];
const res = await sim(steps.map((s) => s[1]));
let failed = 0; const R: Record<string, Hex> = {};
steps.forEach(([name, , want], i) => {
  const got = res[i].status === "0x1" ? "ok" : "revert"; R[name] = res[i].returnData;
  if (got !== want) { failed++; console.log(`FAIL  ${name}: expected ${want}, got ${got} ${res[i].returnData.slice(0, 74)}`); }
  else if (/^(deploy|factory|anyone|a |A: |B: )/.test(name)) console.log(`pass  ${name}`);
});
const n = (k: string) => BigInt(R[k]);
const addr = (k: string) => ("0x" + R[k].slice(26)).toLowerCase();
const check = (name: string, ok: boolean, detail = "") => { if (!ok) failed++; console.log(`${ok ? "pass" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); };
check("the factory remembers both vaults", addr("vaultOf A") === vA.toLowerCase() && addr("vaultOf B") === vB.toLowerCase() && n("count") === 2n);
check("both vaults pay the platform share to the factory's recipient at 10%", addr("A recipient") === T && addr("B recipient") === T && n("B bps") === 1000n);
check("the hook-pool vault carries its pool's hook", addr("B hooks") === kB.hooks.toLowerCase());
check("A: trading fees set a share aside and the payout reached the recipient exactly", n("A owed0") > 0n && n("T hype 1") - n("T hype 0") === n("A owed0") && n("T usdc 1") - n("T usdc 0") === n("A owed1"), `${n("A owed0")} wei HYPE, ${n("A owed1")} USDC units`);
const [wA0, wA1] = outV("withdraw", R["A: alice withdraws all"]), [dA, uA0, uA1] = outV("deposit", R["A: alice deposits"]);
check("A: alice's withdrawal is worth more liquidity than she put in", wA0 * wA1 > uA0 * uA1 && dA === liqA - 1000n);
check("A: only the locked minimum is left", n("A supply") === 1000n, `idle ${n("A hype left")} wei, ${n("A usdc left")} USDC units`);
const paidHype = n("alice hype 0") - n("alice hype 1"), paidHylq = n("alice hylq 0") - n("alice hylq 1");
const gotHype = n("alice hype 2") - n("alice hype 1"), gotHylq = n("alice hylq 2") - n("alice hylq 1");
check("B: the deposit went into the hook pool", n("B liquidity") === liqB, `paid ${paidHype} wei HYPE + ${paidHylq} HYLQ units`);
check("B: platform payout matched what was set aside", n("T hype 3") - n("T hype 2") === n("B owed0") && n("T hylq 1") - n("T hylq 0") === n("B owed1"), `${n("B owed0")} wei HYPE, ${n("B owed1")} HYLQ units set aside`);
check("B: alice got her position back, worth at least 99.9% of the liquidity she paid for", gotHype * gotHylq * 1000n >= paidHype * paidHylq * 999n, `back ${gotHype} wei HYPE + ${gotHylq} HYLQ units`);
check("B: only the locked minimum is left", n("B supply") === 1000n && n("B liquidity end") <= 1100n, `liquidity ${n("B liquidity end")}, idle ${n("B hype left")} wei, ${n("B hylq left")} HYLQ units`);
console.log(failed ? `\n${failed} check(s) FAILED` : "\nall checks passed");
process.exit(failed ? 1 : 0);
