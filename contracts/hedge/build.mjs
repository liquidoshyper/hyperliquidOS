// Compiles the testnet hedge experiment on its own. Kept apart from ../build.mjs on purpose:
// that script rewrites the artifacts of the deployed mainnet vaults and must not be re-run for this.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
const require = createRequire(import.meta.url);
const solc = require("solc");
const file = "src/HylqHedgeVault.sol";
const input = { language: "Solidity", sources: { [file]: { content: readFileSync(file, "utf8") } },
  settings: { optimizer: { enabled: true, runs: 200 }, viaIR: true, evmVersion: "cancun", outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } } } };
const find = (p) => {
  for (const c of [p, p.replace(/^elysium-lib\//, "lib/elysium-lib/src/"), "node_modules/" + p, "node_modules/" + p.replace(/^solady\//, "solady/src/")]) if (existsSync(c)) return { contents: readFileSync(c, "utf8") };
  return { error: "not found: " + p };
};
const out = JSON.parse(solc.compile(JSON.stringify(input), { import: find }));
const errors = (out.errors ?? []).filter((e) => e.severity === "error");
for (const e of errors) console.error(e.formattedMessage);
if (errors.length) process.exit(1);
mkdirSync("out", { recursive: true });
for (const [name, c] of Object.entries(out.contracts[file])) {
  writeFileSync(`out/${name}.json`, JSON.stringify({ abi: c.abi, bytecode: `0x${c.evm.bytecode.object}` }));
  console.log(`${name}: ${c.evm.bytecode.object.length / 2} bytes`);
}
