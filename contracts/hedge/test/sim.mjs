// One-call simulations of the testnet experiments against live Elysium testnet state. Sends nothing.
import { createRequire } from "node:module"; import { readFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const solc = require("solc");
const { createPublicClient, http, encodeDeployData, encodeFunctionData, decodeFunctionResult, parseEther, getAddress } = require("viem");
const art = (n) => JSON.parse(readFileSync(`out/${n}.json`, "utf8"));
const simOut = JSON.parse(solc.compile(JSON.stringify({ language: "Solidity", sources: { "Sim.sol": { content: readFileSync("test/Sim.sol", "utf8") } }, settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "cancun", outputSelection: { "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"] } } } })));
if ((simOut.errors ?? []).some((e) => e.severity === "error")) { console.error(simOut.errors.map((e) => e.formattedMessage).join("\n")); process.exit(1); }
const S = (n) => ({ abi: simOut.contracts["Sim.sol"][n].abi, bytecode: "0x" + simOut.contracts["Sim.sol"][n].evm.bytecode.object, runtime: "0x" + simOut.contracts["Sim.sol"][n].evm.deployedBytecode.object });
const Sim = S("Sim"), Actor = S("SimActor"), Token = S("SimToken");
const c = createPublicClient({ transport: http(process.env.RPC || "https://testnet-rpc.elysium.kinetiq.xyz") });
const SIM = "0x00000000000000000000000000000000005151aa";
const made = (n) => getAddress("0x" + "51".repeat(19) + n.toString(16).padStart(2, "0"));
const HYPE = 135, EX = { user: "0xfc1e58db628f96f05938a0982577d445c4a301d2", vault: "0xa15099a30bbf2e68942d6f4c43d70d04faeab0a0", active: "0xc64cc00b46101bd40aa1c3121195e85c0b0918d8" };
const big = (k, v) => (typeof v === "bigint" ? v.toString() : v);

async function run(name, inits, calls, actors = []) {
  const data = encodeFunctionData({ abi: Sim.abi, functionName: "run", args: [inits, calls.map((x) => ({ target: BigInt(x.t ?? 0), toAddr: x.to ?? "0x0000000000000000000000000000000000000000", via: x.via ?? "0x0000000000000000000000000000000000000000", value: x.value ?? 0n, data: encodeFunctionData({ abi: x.abi, functionName: x.fn, args: x.args ?? [] }) }))] });
  const stateOverride = [{ address: SIM, code: Sim.runtime, balance: parseEther("100") }, ...actors.map((a) => ({ address: a, code: Actor.runtime, balance: parseEther("10") }))];
  let res;
  try { res = await c.call({ to: SIM, data, stateOverride, gas: 60_000_000n }); } catch (e) { console.log(`\n## ${name}\nCALL FAILED: ${String(e.shortMessage || e.message).slice(0, 300)}`); return; }
  const [addrs, oks, outs] = decodeFunctionResult({ abi: Sim.abi, functionName: "run", data: res.data });
  console.log(`\n## ${name}\ndeployed: ${addrs.map((a) => (a === "0x0000000000000000000000000000000000000000" ? "FAILED" : "ok")).join(", ")}`);
  calls.forEach((x, i) => {
    let shown;
    if (!oks[i]) shown = "REVERT " + outs[i].slice(0, 74);
    else if (x.quiet) shown = "ok";
    else { try { shown = JSON.stringify(decodeFunctionResult({ abi: x.abi, functionName: x.fn, data: outs[i] }), big); } catch { shown = "ok " + outs[i].slice(0, 66); } }
    console.log(`- ${x.label ?? x.fn}: ${shown.slice(0, 900)}`);
  });
}
const tokenInit = Token.bytecode;
const only = process.argv[2];
const want = (n) => !only || only === n;

if (want("usd")) { const A = art("HylqSyntheticDollar");
  await run("Synthetic dollar: 100 kHYPE in, dollars out, backing read (HyperCore account = Hyperliquid's testnet vault)", [tokenInit, encodeDeployData({ abi: A.abi, bytecode: A.bytecode, args: [SIM, made(0), HYPE, 1, "0x0000000000000000000000000000000000000000"] })], [
    { t: 0, abi: Token.abi, fn: "mint", args: [SIM, parseEther("100")], quiet: true },
    { t: 1, abi: A.abi, fn: "linkExistingCoreAccount", args: [1, EX.active], quiet: true },
    { t: 1, abi: A.abi, fn: "mint", args: [SIM, parseEther("100")] },
    { t: 1, abi: A.abi, fn: "backing" },
    { t: 1, abi: A.abi, fn: "redeem", args: [parseEther("10")], label: "redeem 10 hUSD" },
  ]); }
if (want("lp")) { const A = art("HylqAutoHedgedLP");
  await run("Auto-hedged LP: 500 HYPE of exposure, hedge sized from the live book", [encodeDeployData({ abi: A.abi, bytecode: A.bytecode, args: [SIM, HYPE, 1, "0x0000000000000000000000000000000000000000"] })], [
    { abi: A.abi, fn: "linkExistingCoreAccount", args: [1, EX.user], quiet: true },
    { abi: A.abi, fn: "setExposure", args: [EX.user, 500n * 10n ** 8n], quiet: true },
    { abi: A.abi, fn: "depthQuote", args: [500n * 10n ** 8n, false, 100], label: "depthQuote sell 500 HYPE, 1% limit" },
    { abi: A.abi, fn: "depthQuote", args: [5n * 10n ** 8n, false, 100], label: "depthQuote sell 5 HYPE, 1% limit" },
    { abi: A.abi, fn: "depthQuote", args: [500n * 10n ** 8n, true, 100], label: "depthQuote buy 500 HYPE, 1% limit" },
    { abi: A.abi, fn: "previewRebalance", args: [100] },
    { abi: A.abi, fn: "quoteReserve", args: [0n] },
  ]); }
if (want("hlp")) { const A = art("HylqHLPToken");
  await run("Tokenized vault share: NAV from a real testnet vault deposit, 1,000 USDC deposited", [tokenInit, encodeDeployData({ abi: A.abi, bytecode: A.bytecode, args: [SIM, made(0), EX.vault, 1, "0x0000000000000000000000000000000000000000"] })], [
    { t: 0, abi: Token.abi, fn: "mint", args: [SIM, 1000n * 10n ** 6n], quiet: true },
    { t: 1, abi: A.abi, fn: "linkExistingCoreAccount", args: [1, EX.user], quiet: true },
    { t: 1, abi: A.abi, fn: "nav", label: "nav before" },
    { t: 1, abi: A.abi, fn: "deposit", args: [SIM, 1000n * 10n ** 6n] },
    { t: 1, abi: A.abi, fn: "nav", label: "nav after" },
  ]); }
if (want("pol")) { const A = art("HylqProofOfLiquidity");
  for (const [coin, asset] of [["HYPE", HYPE], ["BTC", 3], ["ETH", 4]])
    await run(`Proof of liquidity: ${coin} perp, 50 bps band, maker = Hyperliquid's testnet vault`, [A.bytecode], [
      { abi: A.abi, fn: "createProgram", args: [asset, 50, 12, 100_000n * 10n ** 8n, parseEther("0.0001")], value: parseEther("1") },
      { abi: A.abi, fn: "quoteOf", args: [0n, EX.active] },
      { abi: A.abi, fn: "sample", args: [0n, EX.active], label: "sample (first: starts the clock)" },
    ]); }
if (want("duel")) { const A = art("HylqDuel");
  await run("Duel: two real testnet accounts stake 0.1 HYPE each", [A.bytecode], [
    { abi: A.abi, fn: "accountValue", args: [EX.active], label: "accountValue A" },
    { abi: A.abi, fn: "accountValue", args: [EX.user], label: "accountValue B" },
    { abi: A.abi, fn: "create", args: [600], via: EX.active, value: parseEther("0.1") },
    { abi: A.abi, fn: "join", args: [0n], via: EX.user, value: parseEther("0.1"), quiet: true },
    { abi: A.abi, fn: "standing", args: [0n] },
    { abi: A.abi, fn: "settle", args: [0n], label: "settle before time (must revert)" },
  ], [EX.active, EX.user]); }
