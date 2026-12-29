// Copies the Nimbus SDK's WebAssembly modules into public/nimbus and bundles its prover worker
// into one ES module beside them, so the browser can load them by plain URL. The SDK checks each
// module's digest, so the files are copied unchanged.
import { build } from "esbuild";
import { copyFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const out = join(root, "public", "nimbus");
const pkg = (name) => join(root, "node_modules", "@umbra-privacy", name);

const WASM = {
  "primitives.wasm": ["nimbus-pqc-primitives-webassembly", "webassembly/nimbus_primitives_wasm_bg.wasm"],
  "enclave-cryptography.wasm": ["nimbus-pqc-enclave-cryptography-webassembly", "webassembly/enclave_cryptography_wasm_bg.wasm"],
  "protocol-cryptography.wasm": ["nimbus-pqc-protocol-cryptography-webassembly", "webassembly/nimbus_pqc_protocol_cryptography_wasm_bg.wasm"],
  "note-sealing.wasm": ["nimbus-pqc-note-sealing-webassembly", "webassembly/nimbus_pqc_note_sealing_wasm_bg.wasm"],
  "circuit-inputs.wasm": ["nimbus-pqc-circuit-inputs-webassembly", "webassembly/nimbus_pqc_circuit_inputs_bg.wasm"],
  "prover-single.wasm": ["nimbus-pqc-prover-webassembly", "webassembly/single/nimbus_binary_prover_wasm_bg.wasm"],
};

await mkdir(out, { recursive: true });
for (const [name, [p, file]] of Object.entries(WASM)) await copyFile(join(pkg(p), file), join(out, name));
await build({
  entryPoints: [join(pkg("nimbus-pqc-prover-webassembly"), "dist/browser-worker.js")],
  outfile: join(out, "prover-worker.js"),
  bundle: true, format: "esm", platform: "browser", target: "es2022", minify: true, logLevel: "warning",
});
console.log("nimbus assets ready in public/nimbus");
