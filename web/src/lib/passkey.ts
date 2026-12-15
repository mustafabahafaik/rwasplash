// Browser-only passkey smart accounts (Smart Account Kit + OpenZeppelin smart
// account). "Continue with passkey" creates a WebAuthn passkey (Windows Hello,
// Touch ID, a phone...) and deploys a smart account (a C address) for it; every
// transaction is signed with the passkey and submitted fee-free through our
// /api/relay (OpenZeppelin Relayer Channels pays). No wallet, no XLM, no seed.
// The kit is loaded lazily: it touches IndexedDB and WebAuthn.
import type { contract } from "@stellar/stellar-sdk";
import { config } from "./config";
import { RelayError } from "./errors";
import { ACCOUNT_WASM_HASH, WEBAUTHN_VERIFIER } from "./passkeyConfig";

type Kit = import("smart-account-kit").SmartAccountKit;

let kitPromise: Promise<Kit> | null = null;

function loadKit(): Promise<Kit> {
  if (!kitPromise) {
    kitPromise = import("smart-account-kit").then(
      ({ SmartAccountKit, IndexedDBStorage }) =>
        new SmartAccountKit({
          rpcUrl: config.rpcUrl,
          networkPassphrase: config.networkPassphrase,
          accountWasmHash: ACCOUNT_WASM_HASH,
          webauthnVerifierAddress: WEBAUTHN_VERIFIER,
          relayerUrl: `${window.location.origin}/api/relay`,
          storage: new IndexedDBStorage(),
          rpName: "RWASplash (testnet)",
        }),
    );
    kitPromise.catch(() => (kitPromise = null));
  }
  return kitPromise;
}

/** The user closed the passkey prompt (or it timed out). */
const cancelled = (e: unknown) => /NotAllowedError|cancel|abort|timed out/i.test(String((e as Error)?.name ?? "") + String((e as Error)?.message ?? e));

/**
 * /api/relay refused, limited or could not forward the transaction. A contract error code in the
 * text means the vault refused it: friendlyError names that one itself.
 */
const relayFailed = (msg: string) =>
  !/Error\(Contract, #\d+\)/.test(msg) && /relayer|fee-sponsored|sponsor|please wait a few seconds/i.test(msg);

/**
 * Reconnects to this browser's passkey account (asking for the passkey if
 * there is no stored session), or creates a new passkey and deploys its
 * smart account when `create` is true. Resolves the C address, or null when
 * there is nothing to connect. Failures (a closed prompt included) are thrown
 * with their WebAuthn name, so friendlyError can explain them.
 */
export async function connectPasskey(create: boolean): Promise<string | null> {
  const kit = await loadKit();
  if (create) {
    const name = `saver ${new Date().toISOString().slice(0, 16).replace("T", " ")}`;
    const r = await kit.createWallet("RWASplash", name, { autoSubmit: true });
    // The passkey exists; only the fee-sponsored deployment can fail here.
    if (r.submitResult && !r.submitResult.success) {
      throw new RelayError(`The smart account could not be deployed: ${r.submitResult.error.message}`);
    }
    return r.contractId;
  }
  const r = await kit.connectWallet({ prompt: true });
  return r?.contractId ?? null;
}

/** Restores the stored passkey session without a prompt; null if there is none. */
export async function restorePasskey(): Promise<string | null> {
  const kit = await loadKit();
  try {
    return (await kit.connectWallet())?.contractId ?? null;
  } catch {
    return null;
  }
}

export async function disconnectPasskey() {
  if (!kitPromise) return;
  try {
    await (await kitPromise).disconnect();
  } catch {
    // Nothing to clear.
  }
}

/**
 * Signs `tx` (simulated with the smart account as the authorizing address)
 * with the passkey and submits it fee-free via /api/relay. Returns the hash.
 */
export async function passkeySignAndSubmit<T>(address: string, tx: contract.AssembledTransaction<T>): Promise<string> {
  const kit = await loadKit();
  if (kit.contractId !== address) {
    const restored = await kit.connectWallet({ contractId: address, prompt: true }).catch(() => null);
    if (restored?.contractId !== address) throw new Error("Reconnect your passkey (Continue with passkey) and try again.");
  }
  const r = await kit.signAndSubmit(tx);
  if (!r.success) {
    if (cancelled(r.error)) throw new Error("Passkey request cancelled.");
    if (relayFailed(r.error.message)) throw new RelayError(r.error.message);
    throw new Error(r.error.message);
  }
  return r.hash;
}
