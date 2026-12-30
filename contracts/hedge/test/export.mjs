// Writes the compiled testnet experiments (ABI + creation code) and the simulation helpers for the Lab page.
// Run after `node build.mjs`: `node test/export.mjs`.
import { createRequire } from "node:module"; import { readFileSync, writeFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const solc = require("solc");
const out = JSON.parse(solc.compile(JSON.stringify({ language: "Solidity", sources: { "Sim.sol": { content: readFileSync("test/Sim.sol", "utf8") } }, settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "cancun", outputSelection: { "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"] } } } })));
if ((out.errors ?? []).some((e) => e.severity === "error")) { console.error(out.errors.map((e) => e.formattedMessage).join("\n")); process.exit(1); }
const s = (n) => out.contracts["Sim.sol"][n];
const fnOnly = (abi) => abi.filter((x) => x.type === "function");
const ideas = {};
for (const n of ["HylqSyntheticDollar", "HylqAutoHedgedLP", "HylqHLPToken", "HylqProofOfLiquidity", "HylqDuel"]) {
  const a = JSON.parse(readFileSync(`out/${n}.json`, "utf8"));
  ideas[n] = { abi: a.abi.filter((x) => x.type === "function" || x.type === "constructor"), bytecode: a.bytecode };
}
const file = "../../src/lib/terminal/ideas-artifact.json";
writeFileSync(file, JSON.stringify({
  sim: { abi: fnOnly(s("Sim").abi), runtime: "0x" + s("Sim").evm.deployedBytecode.object },
  actor: { runtime: "0x" + s("SimActor").evm.deployedBytecode.object },
  token: { abi: fnOnly(s("SimToken").abi), bytecode: "0x" + s("SimToken").evm.bytecode.object },
  ideas,
}));
console.log("wrote", file, readFileSync(file).length, "bytes");
