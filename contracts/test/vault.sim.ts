// Simulation test for HylqVault against the live HYPE/USDC 0.3% Uniswap v4 pool on Elysium.
// Nothing is sent: every step runs inside one eth_simulateV1 block, so the vault is "deployed" only there.
// Run: RPC_URL=<Elysium RPC> [RPC_AUTHORIZATION="Bearer <key>"] npm test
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

const POSM = "0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518", USDC = "0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65" as Hex, Z = "0x0000000000000000000000000000000000000000" as Hex;
const key = { currency0: Z, currency1: USDC, fee: 3000, tickSpacing: 60, hooks: Z };
const POOL_ID = "0xb3032695ffb0a66e6342876dd2386835471466cb2bb70f341947d98a69e265cc";
const LO = -887220, HI = 887220;
const { abi, bytecode } = JSON.parse(readFileSync(new URL("../out/HylqVault.json", import.meta.url), "utf8")) as { abi: any[]; bytecode: Hex };

const alice = "0x00000000000000000000000000000000000a11ce" as Hex, bob = "0x00000000000000000000000000000000000b0b00" as Hex, carol = "0x0000000000000000000000000000000000ca4a01" as Hex;
const vault = getContractAddress({ from: alice, nonce: 0n });
const dl = BigInt(Math.floor(Date.now() / 1000) + 3600), exp = Number(dl);
const ctor = (k: typeof key, fee = 1000) => encodeDeployData({ abi, bytecode, args: [POSM, STATE_VIEW, PERMIT2, k, fee, "HYLQ Vault HYPE/USDC", "hvHYPE-USDC"] });
const v = (fn: string, args: unknown[] = []) => encodeFunctionData({ abi, functionName: fn, args });
const out = (fn: string, data: Hex) => decodeFunctionResult({ abi, functionName: fn, data }) as any;
const tx = (from: Hex, to: Hex | undefined, data: Hex, value = 0n) => ({ from, ...(to ? { to } : {}), data, value: hx(value) });
const usdcOf = (a: Hex) => tx(a, USDC, encodeFunctionData({ abi: erc20Abi, functionName: "balanceOf", args: [a] }));
const mc = parseAbi(["function getEthBalance(address) view returns (uint256)"]);
const ethOf = (a: Hex) => tx(a, "0xcA11bde05977b3631167028862bE2a173976CA11", encodeFunctionData({ abi: mc, functionName: "getEthBalance", args: [a] }));

const slot0 = await rpc("eth_call", [{ to: STATE_VIEW, data: encodeFunctionData({ abi: stateViewAbi, functionName: "getSlot0", args: [POOL_ID as Hex] }) }, "latest"]);
const sqrtP = decodeFunctionResult({ abi: stateViewAbi, functionName: "getSlot0", data: slot0 })[0];

// Deposits: alice 1 HYPE worth of full-range liquidity, bob 0.4 HYPE worth.
const liqA = liquidityForAmounts(sqrtP, LO, HI, 10n ** 18n, 1n << 100n), needA = amountsForLiquidity(sqrtP, LO, HI, liqA);
const liqB = liquidityForAmounts(sqrtP, LO, HI, 4n * 10n ** 17n, 1n << 100n), needB = amountsForLiquidity(sqrtP, LO, HI, liqB);
const room = (x: bigint) => (x * 102n) / 100n + 2n;
const buyUsdc = (amt: bigint) => buildSwap({ key, zeroForOne: true, amountIn: amt, minOut: 0n, deadline: dl });
const sellUsdc = (amt: bigint) => buildSwap({ key, zeroForOne: false, amountIn: amt, minOut: 0n, deadline: dl });
const apUR = buildApprovals(USDC, 1n << 150n, exp, UNIVERSAL_ROUTER);
const approveVault = encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [vault, 1n << 200n] });
const t = (x: { to: Hex; data: Hex; value: bigint }, from: Hex) => tx(from, x.to, x.data, x.value);

const steps: [string, ReturnType<typeof tx>, "ok" | "revert"][] = [
  ["deploy with a hook key is refused", tx(bob, undefined, ctor({ ...key, hooks: "0x6b1216A40B65c83e9c9e18a562C446697B8cf8EC" })), "revert"],
  ["deploy with a platform fee above 20% is refused", tx(bob, undefined, ctor(key, 2001)), "revert"],
  ["deploy", tx(alice, undefined, ctor(key)), "ok"],
  ["alice buys USDC", t(buyUsdc(3n * 10n ** 18n), alice), "ok"],
  ["bob buys USDC", t(buyUsdc(2n * 10n ** 18n), bob), "ok"],
  ["alice approves vault", tx(alice, USDC, approveVault), "ok"],
  ["bob approves vault", tx(bob, USDC, approveVault), "ok"],
  ["deposit with wrong msg.value reverts", tx(alice, vault, v("deposit", [liqA, room(needA.amount0), room(needA.amount1), alice, dl]), 1n), "revert"],
  ["deposit with too little allowed reverts", tx(alice, vault, v("deposit", [liqA, needA.amount0 / 2n, room(needA.amount1), alice, dl]), needA.amount0 / 2n), "revert"],
  ["A0 eth", ethOf(alice), "ok"], ["A0 usdc", usdcOf(alice), "ok"],
  ["alice deposits", tx(alice, vault, v("deposit", [liqA, room(needA.amount0), room(needA.amount1), alice, dl]), room(needA.amount0)), "ok"],
  ["A1 eth", ethOf(alice), "ok"], ["A1 usdc", usdcOf(alice), "ok"],
  ["B0 eth", ethOf(bob), "ok"], ["B0 usdc", usdcOf(bob), "ok"],
  ["bob deposits", tx(bob, vault, v("deposit", [liqB, room(needB.amount0), room(needB.amount1), bob, dl]), room(needB.amount0)), "ok"],
  ["B1 eth", ethOf(bob), "ok"], ["B1 usdc", usdcOf(bob), "ok"],
  ["liquidity after deposits", tx(carol, vault, v("positionLiquidity")), "ok"],
  // carol trades back and forth to leave fees in the pool
  ["carol approves router", t(apUR.erc20, carol), "ok"], ["carol permit2", t(apUR.permit2, carol), "ok"],
  ["carol buys", t(buyUsdc(20n * 10n ** 18n), carol), "ok"],
  ["carol usdc", usdcOf(carol), "ok"],
  ["carol sells", t(sellUsdc(600_000_000n), carol), "ok"],
  ["carol buys again", t(buyUsdc(8n * 10n ** 18n), carol), "ok"],
  ["compound (called by carol)", tx(carol, vault, v("compound")), "ok"],
  ["liquidity after compound", tx(carol, vault, v("positionLiquidity")), "ok"],
  ["owed0", tx(carol, vault, v("owed0")), "ok"], ["owed1", tx(carol, vault, v("owed1")), "ok"],
  ["dave eth before", ethOf(alice), "ok"], ["dave usdc before", usdcOf(alice), "ok"],
  ["platform fees claimed (called by carol)", tx(carol, vault, v("claimPlatformFees")), "ok"],
  ["dave eth after", ethOf(alice), "ok"], ["dave usdc after", usdcOf(alice), "ok"],
  ["owed0 after claim", tx(carol, vault, v("owed0")), "ok"],
  ["supply", tx(carol, vault, v("totalSupply")), "ok"],
  ["fee recipient", tx(carol, vault, v("feeRecipient")), "ok"], ["fee bps", tx(carol, vault, v("feeBps")), "ok"],
  ["alice shares", tx(carol, vault, v("balanceOf", [alice])), "ok"],
  ["bob shares", tx(carol, vault, v("balanceOf", [bob])), "ok"],
  ["bob cannot withdraw alice's shares", tx(bob, vault, v("withdraw", [liqA, 0n, 0n, bob, dl])), "revert"],
  ["withdraw with too high a minimum reverts", tx(bob, vault, v("withdraw", [liqB, 1n << 120n, 0n, bob, dl])), "revert"],
  ["alice withdraws all", tx(alice, vault, v("withdraw", [liqA - 1000n, 0n, 0n, alice, dl])), "ok"],
  ["bob withdraws all", tx(bob, vault, v("withdraw", [liqB, 0n, 0n, bob, dl])), "ok"],
  ["liquidity at the end", tx(carol, vault, v("positionLiquidity")), "ok"],
  ["supply at the end", tx(carol, vault, v("totalSupply")), "ok"],
  ["vault usdc at the end", usdcOf(vault), "ok"], ["vault eth at the end", ethOf(vault), "ok"],
];
const rich = { balance: hx(100n * 10n ** 18n), nonce: "0x0" };
const res = (await rpc("eth_simulateV1", [{ blockStateCalls: [{ stateOverrides: { [alice]: rich, [bob]: rich, [carol]: rich }, calls: steps.map((s) => s[1]) }], validation: false }, "latest"]))[0].calls as { status: string; returnData: Hex }[];

let failed = 0;
const R: Record<string, Hex> = {};
steps.forEach(([name, , want], i) => {
  const got = res[i].status === "0x1" ? "ok" : "revert";
  R[name] = res[i].returnData;
  if (got !== want) { failed++; console.log(`FAIL  ${name}: expected ${want}, got ${got} ${res[i].returnData.slice(0, 74)}`); }
  else if (!/ (eth|usdc)( before| after)?$|^(supply|liquidity|owed|fee )/.test(name)) console.log(`pass  ${name}`);
});
const n = (k: string) => BigInt(R[k]);
const check = (name: string, ok: boolean, detail = "") => { if (!ok) failed++; console.log(`${ok ? "pass" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`); };

if (!failed) {
  const [sharesA, usedA0, usedA1] = out("deposit", R["alice deposits"]), [sharesB, usedB0, usedB1] = out("deposit", R["bob deposits"]);
  check("alice's shares = liquidity minus the locked minimum", sharesA === liqA - 1000n);
  check("alice paid exactly what the vault reports", n("A0 eth") - n("A1 eth") === usedA0 && n("A0 usdc") - n("A1 usdc") === usedA1, `${usedA0} wei HYPE, ${usedA1} USDC units`);
  check("bob paid exactly what the vault reports", n("B0 eth") - n("B1 eth") === usedB0 && n("B0 usdc") - n("B1 usdc") === usedB1);
  check("bob's shares are in proportion to liquidity added", sharesB === liqB, `${sharesB} for ${liqB}`);
  check("position liquidity = both deposits", n("liquidity after deposits") === liqA + liqB);
  const added = out("compound", R["compound (called by carol)"]) as bigint;
  check("compound added liquidity without minting shares", added > 0n && n("liquidity after compound") === liqA + liqB + added && n("supply") === liqA + liqB, `+${added} liquidity`);
  const fee0 = n("owed0"), fee1 = n("owed1");
  check("a platform fee was set aside from trading fees", fee0 > 0n && fee1 > 0n, `${fee0} wei HYPE, ${fee1} USDC units`);
  check("the claim paid exactly that to the deployer and cleared it", n("dave eth after") - n("dave eth before") === fee0 && n("dave usdc after") - n("dave usdc before") === fee1 && n("owed0 after claim") === 0n);
  check("the fee recipient is the deployer and the rate is 10%", (out("feeRecipient", R["fee recipient"]) as string).toLowerCase() === alice && Number(out("feeBps", R["fee bps"])) === 1000);
  const [wA0, wA1] = out("withdraw", R["alice withdraws all"]), [wB0, wB1] = out("withdraw", R["bob withdraws all"]);
  // Value in USDC units at the starting price; the price moved a little during carol's trades, so compare shares, not absolutes.
  const val = (a0: bigint, a1: bigint) => ((a0 * sqrtP * sqrtP) >> 192n) + a1;
  const inA = val(usedA0, usedA1), outA = val(wA0, wA1), inB = val(usedB0, usedB1), outB = val(wB0, wB1);
  check("alice and bob are paid in proportion to their shares", (() => { const x = outA * sharesB, y = outB * sharesA; const d = x > y ? x - y : y - x; return d * 1_000_000n < x; })(), `alice ${inA} -> ${outA}, bob ${inB} -> ${outB} USDC units at the start price`);
  check("fees made both withdrawals worth more liquidity than was put in", wA0 * wA1 > usedA0 * usedA1 && wB0 * wB1 > usedB0 * usedB1);
  check("only the locked minimum is left", n("supply at the end") === 1000n && n("liquidity at the end") > 0n && n("liquidity at the end") < 1000n + added, `liquidity ${n("liquidity at the end")}, idle ${n("vault eth at the end")} wei, ${n("vault usdc at the end")} USDC units`);
}
console.log(failed ? `\n${failed} check(s) failed` : "\nall checks passed");
process.exit(failed ? 1 : 0);
