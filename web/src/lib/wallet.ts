// Browser-only wallet layer on Stellar Wallets Kit, Freighter only, testnet.
// (Kit 2.x ships the Freighter module under its new name, "Varial".)
// The kit touches `window`/`localStorage` at import time, so it is loaded
// lazily, never during server rendering.
import { config } from "./config";

type Kit = typeof import("@creit.tech/stellar-wallets-kit/sdk").StellarWalletsKit;

let kitPromise: Promise<{ kit: Kit; walletId: string }> | null = null;

function loadKit() {
  if (!kitPromise) {
    kitPromise = (async () => {
      const [{ StellarWalletsKit }, { VarialModule, VARIAL_ID }, { Networks }] = await Promise.all([
        import("@creit.tech/stellar-wallets-kit/sdk"),
        import("@creit.tech/stellar-wallets-kit/modules/varial"),
        import("@creit.tech/stellar-wallets-kit/types"),
      ]);
      StellarWalletsKit.init({
        modules: [new VarialModule()],
        selectedWalletId: VARIAL_ID,
        network: Networks.TESTNET,
      });
      return { kit: StellarWalletsKit, walletId: VARIAL_ID };
    })();
    kitPromise.catch(() => (kitPromise = null));
  }
  return kitPromise;
}

// ---------------------------------------------------------------- persisted address
// A tiny external store so React reads it with useSyncExternalStore.

const STORAGE_KEY = "rwasplash.wallet.address";
const listeners = new Set<() => void>();
let memoryAddress: string | null = null; // fallback when localStorage is blocked

export function getStoredAddress(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return memoryAddress;
  }
}

function setStoredAddress(address: string | null) {
  memoryAddress = address;
  try {
    if (address) window.localStorage.setItem(STORAGE_KEY, address);
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Private mode or storage disabled: keep the in-memory value only.
  }
  listeners.forEach((l) => l());
}

export function subscribeAddress(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => e.key === STORAGE_KEY && listener();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

// ---------------------------------------------------------------- actions

function errorMessage(e: unknown): string {
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return String(e);
}

/** A wallet error that keeps the kit's numeric code (-4 = the user rejected the request). */
export class WalletError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message);
    this.name = "WalletError";
  }
}

function walletError(e: unknown): WalletError {
  const code = e && typeof e === "object" && "code" in e ? Number((e as { code: unknown }).code) : undefined;
  return new WalletError(errorMessage(e), Number.isFinite(code) ? code : undefined);
}

/** Asks Freighter for access and remembers the address. Returns a warning if Freighter is not on testnet. */
export async function connectWallet(): Promise<{ address: string; warning?: string }> {
  const { kit, walletId } = await loadKit();
  kit.setWallet(walletId);
  let address: string;
  try {
    ({ address } = await kit.fetchAddress());
  } catch (e) {
    const msg = errorMessage(e);
    if (/not connected|not installed|not available/i.test(msg)) {
      throw new Error("Varial (formerly Freighter) wallet not found. Install the Varial extension, then try again.");
    }
    throw new Error(msg);
  }
  setStoredAddress(address);
  return { address, warning: await networkWarning() };
}

export async function disconnectWallet() {
  setStoredAddress(null);
  try {
    const { kit } = await loadKit();
    await kit.disconnect();
  } catch {
    // Nothing to clean up in the kit.
  }
}

/** A message when Freighter is set to another network than ours, else undefined. */
export async function networkWarning(): Promise<string | undefined> {
  try {
    const { kit, walletId } = await loadKit();
    kit.setWallet(walletId);
    const { networkPassphrase } = await kit.getNetwork();
    if (networkPassphrase !== config.networkPassphrase) {
      return "Varial (formerly Freighter) is not on Testnet. Switch the network in Varial to Testnet.";
    }
  } catch {
    // Freighter locked or missing: signing will report it.
  }
  return undefined;
}

/** Signs a transaction XDR with Freighter on testnet. */
export async function signTransaction(xdr: string, address: string): Promise<string> {
  const { kit, walletId } = await loadKit();
  kit.setWallet(walletId);
  const warning = await networkWarning();
  if (warning) throw new Error(warning);
  try {
    const { signedTxXdr } = await kit.signTransaction(xdr, {
      networkPassphrase: config.networkPassphrase,
      address,
    });
    return signedTxXdr;
  } catch (e) {
    throw walletError(e);
  }
}
