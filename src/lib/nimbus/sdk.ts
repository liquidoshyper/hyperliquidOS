// Thin wrapper around the Nimbus browser SDK (by Umbra), loaded only when the user starts the flow.
// The WebAssembly modules and the prover worker are served from /nimbus (see scripts/nimbus-assets.mjs).
// Nothing here stores a phrase or a key: the SDK keeps its own records in the browser's IndexedDB.
import type { EvmAccount, EvmClient, EvmProviderWallet, EvmWalletProvider, HistoryItem, PaymentPreview, PaymentReceipt, RegistrationPreview } from "@umbra-privacy/nimbus-pqc-evm-browser-client";

export type { EvmAccount, EvmClient, EvmProviderWallet, PaymentPreview, PaymentReceipt, RegistrationPreview, HistoryItem };
export type Sdk = typeof import("@umbra-privacy/nimbus-pqc-evm-browser-client");

export const NIMBUS_RPC = "https://rpc.elysium.kinetiq.xyz";
const file = (name: string) => ({ href: new URL(`/nimbus/${name}`, window.location.origin).href });

let loaded: Promise<Sdk> | undefined;
export const loadSdk = () => (loaded ??= import("@umbra-privacy/nimbus-pqc-evm-browser-client"));

/** Opens one client for the page. No wallet is touched. Images of the relayer's enclave are not checked against a signed list (none is published for Elysium yet); attestation is still checked on payment. */
export async function openClient(): Promise<{ sdk: Sdk; client: EvmClient }> {
  const sdk = await loadSdk();
  const client = await sdk.createBrowserClient({
    deployment: sdk.elysiumMainnetDeployment({}),
    evmRpcEndpoint: NIMBUS_RPC,
    acceptUncheckedRelayerImages: true,
    synchronisationIntervalMilliseconds: sdk.toUnsignedInteger32(15_000n),
    proverWorker: file("prover-worker.js"),
    webAssemblyModules: {
      primitives: file("primitives.wasm"),
      enclaveCryptography: file("enclave-cryptography.wasm"),
      protocolCryptography: file("protocol-cryptography.wasm"),
      noteSealing: file("note-sealing.wasm"),
      circuitInputs: file("circuit-inputs.wasm"),
      proverSingle: file("prover-single.wasm"),
    },
  });
  return { sdk, client };
}

export function connectWallet(sdk: Sdk, client: EvmClient, provider: EvmWalletProvider, address: string): EvmProviderWallet {
  const parsed = sdk.parseRecipient(client, { text: address });
  if (parsed.kind !== "wallet") throw new Error("Select an EVM wallet");
  return sdk.connectProviderWallet(sdk.createContext(), { address: parsed.wallet, chain: sdk.elysiumMainnetDeployment({}).chain }, undefined, undefined, { provider });
}

/** Reads the HYPE (wrapped native) balance of the private account, as text with 18 decimals. */
export async function hypeBalance(sdk: Sdk, account: EvmAccount): Promise<{ available: string; pending: string }> {
  const b = await sdk.readBalances(account);
  const mint = String(sdk.elysiumMainnetContractAddresses.wrappedNative).toLowerCase();
  const row = b.mints.find((m) => String(m.mint).toLowerCase() === mint);
  const d = sdk.toUnsignedInteger8(18n);
  return { available: row ? sdk.formatTokenAmount(row.available, d) : "0", pending: row ? sdk.formatTokenAmount(row.pendingIncoming, d) : "0" };
}

export const hype = (sdk: Sdk, v: Parameters<Sdk["formatTokenAmount"]>[0]) => sdk.formatTokenAmount(v, sdk.toUnsignedInteger8(18n));
