// Compiles the testnet hedge experiment on its own. Kept apart from ../build.mjs on purpose:
// that script rewrites the artifacts of the deployed mainnet vaults and must not be re-run for this.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
const require = createRequire(import.meta.url);
const solc = require("solc");
const files = ["src/HylqHedgeVault.sol", ...["HylqSyntheticDollar", "HylqAutoHedgedLP", "HylqHLPToken", "HylqProofOfLiquidity", "HylqDuel"].map((n) => `src/ideas/${n}.sol`)];
const input = { language: "Solidity", sources: Object.fromEntries(files.map((f) => [f, { content: readFileSync(f, "utf8") }])),
  settings: { optimizer: { enabled: true, runs: 200 }, viaIR: true, evmVersion: "cancun", outputSelection: { "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object"] } } } };
const find = (p) => {
  for (const c of [p, "src/ideas/" + p.replace(/^.*\//, ""), p.replace(/^elysium-lib\//, "lib/elysium-lib/src/"), "node_modules/" + p, "node_modules/" + p.replace(/^solady\//, "solady/src/")]) if (existsSync(c)) return { contents: readFileSync(c, "utf8") };
  return { error: "not found: " + p };
};
const out = JSON.parse(solc.compile(JSON.stringify(input), { import: find }));
const errors = (out.errors ?? []).filter((e) => e.severity === "error");
for (const e of errors) console.error(e.formattedMessage);
if (errors.length) process.exit(1);
mkdirSync("out", { recursive: true });
for (const file of files) for (const [name, c] of Object.entries(out.contracts[file])) {
  if (!c.evm.bytecode.object) continue; // abstract bases and interfaces
  writeFileSync(`out/${name}.json`, JSON.stringify({ abi: c.abi, bytecode: `0x${c.evm.bytecode.object}`, runtime: `0x${c.evm.deployedBytecode.object}` }));
  console.log(`${name}: ${c.evm.deployedBytecode.object.length / 2} bytes`);
}
