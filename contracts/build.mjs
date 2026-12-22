// Compile src/*.sol with the bundled solc and write ABI + bytecode to out/.
import { createRequire } from "node:module";
import { readFileSync, writeFileSync, mkdirSync, readdirSync, existsSync } from "node:fs";
const require = createRequire(import.meta.url);
const solc = require("solc");
const sources = {};
for (const f of readdirSync("src")) if (f.endsWith(".sol")) sources[`src/${f}`] = { content: readFileSync(`src/${f}`, "utf8") };
const input = {
  language: "Solidity", sources,
  settings: { optimizer: { enabled: true, runs: 200 }, viaIR: true, evmVersion: "cancun", outputSelection: { "*": { "*": ["abi", "evm.bytecode.object", "evm.deployedBytecode.object", "evm.deployedBytecode.immutableReferences"] } } },
};
const findImports = (p) => {
  for (const c of [p, `node_modules/${p}`]) if (existsSync(c)) return { contents: readFileSync(c, "utf8") };
  return { error: `not found: ${p}` };
};
const out = JSON.parse(solc.compile(JSON.stringify(input), { import: findImports }));
const errors = (out.errors ?? []).filter((e) => e.severity === "error");
for (const e of out.errors ?? []) if (e.severity === "error" || process.env.WARNINGS) console.error(e.formattedMessage);
if (errors.length) process.exit(1);
mkdirSync("out", { recursive: true });
for (const file of Object.keys(sources)) for (const [name, c] of Object.entries(out.contracts[file])) {
  if (!c.evm.bytecode.object) continue;
  writeFileSync(`out/${name}.json`, JSON.stringify({ abi: c.abi, bytecode: `0x${c.evm.bytecode.object}` }));
  console.log(`${name}: ${c.evm.bytecode.object.length / 2} bytes`);
  // The web app deploys the vault from the visitor's wallet and checks that an address really runs this
  // code: the runtime bytes with the constructor-set (immutable) slots blanked out must be identical.
  // The factory is deployed once from a wallet in the Terminal; the vaults it creates are recognised by asking it.
  if (name === "HylqVaultFactory") writeFileSync("../src/lib/terminal/vault-factory-artifact.json", JSON.stringify({ abi: c.abi, bytecode: `0x${c.evm.bytecode.object}` }));
  if (name === "HylqVault") {
    const spans = Object.values(c.evm.deployedBytecode.immutableReferences ?? {}).flat().map((r) => [r.start, r.length]).sort((a, b) => a[0] - b[0]);
    writeFileSync("../src/lib/terminal/vault-artifact.json", JSON.stringify({ abi: c.abi, bytecode: `0x${c.evm.bytecode.object}`, runtime: `0x${c.evm.deployedBytecode.object}`, immutables: spans }));
  }
}
