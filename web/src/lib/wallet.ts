// Browser-only wallet layer on Stellar Wallets Kit 2.x, testnet only.
// "Connect wallet" opens the kit's wallet picker (authModal) with Varial
// (formerly Freighter; first and default), xBull, Albedo (web, no extension),
// LOBSTR, Hana and Rabet. The chosen wallet id is stored next to the address
// so a reload keeps using the same wallet.
// The kit touches `window`/`localStorage` at import time, so it is loaded
// lazily, never during server rendering.

import { PASSKEY_WALLET_ID } from "./passkeyConfig";
import { disconnectPasskey } from "./passkey";

type Kit = typeof import("@creit.tech/stellar-wallets-kit/sdk").StellarWalletsKit;

/**
 * Wallets offered in the picker, in this order. The ids are the installed
 * kit's *_ID constants (checked against the modules when the kit loads), kept
 * here as strings so names are known without loading the kit.
 */
export const WALLETS = [
  { id: "varial", name: "Varial (formerly Freighter)" },
  { id: "xbull", name: "xBull" },
  { id: "albedo", name: "Albedo" },
  { id: "lobstr", name: "LOBSTR" },
  { id: "hana", name: "Hana Wallet" },
  { id: "rabet", name: "Rabet" },
] as const;
const DEFAULT_WALLET_ID = "varial";

/** The only module in the list that can report its network (getNetwork). */
const REPORTS_NETWORK = new Set<string>(["varial"]);

let kitPromise: Promise<{ kit: Kit; testnet: string }> | null = null;

function loadKit() {
  if (!kitPromise) {
    kitPromise = (async () => {
      const [{ StellarWalletsKit }, { Networks, SwkAppDarkTheme }, varial, xbull, albedo, lobstr, hana, rabet] =
        await Promise.all([
          import("@creit.tech/stellar-wallets-kit/sdk"),
          import("@creit.tech/stellar-wallets-kit/types"),
          import("@creit.tech/stellar-wallets-kit/modules/varial"),
          import("@creit.tech/stellar-wallets-kit/modules/xbull"),
          import("@creit.tech/stellar-wallets-kit/modules/albedo"),
          import("@creit.tech/stellar-wallets-kit/modules/lobstr"),
          import("@creit.tech/stellar-wallets-kit/modules/hana"),
          import("@creit.tech/stellar-wallets-kit/modules/rabet"),
        ]);
      const modules = [
        new varial.VarialModule(),
        new xbull.xBullModule(),
        new albedo.AlbedoModule(),
        new lobstr.LobstrModule(),
        new hana.HanaModule(),
        new rabet.RabetModule(),
      ];
      const ids: string[] = [varial.VARIAL_ID, xbull.XBULL_ID, albedo.ALBEDO_ID, lobstr.LOBSTR_ID, hana.HANA_ID, rabet.RABET_ID];
      ids.forEach((id, i) => {
        if (id !== WALLETS[i].id) console.warn(`wallet id mismatch: kit "${id}", ours "${WALLETS[i].id}"`);
      });
      const stored = getStoredWalletId();
      StellarWalletsKit.init({
        modules,
        selectedWalletId: stored && ids.includes(stored) ? stored : DEFAULT_WALLET_ID,
        network: Networks.TESTNET,
        theme: SwkAppDarkTheme,
        authModal: { showInstallLabel: true, hideUnsupportedWallets: false },
      });
      return { kit: StellarWalletsKit, testnet: Networks.TESTNET as string };
    })();
    kitPromise.catch(() => (kitPromise = null));
  }
  return kitPromise;
}

// ---------------------------------------------------------------- persisted address + wallet id
// A tiny external store so React reads it with useSyncExternalStore.

const STORAGE_KEY = "rwasplash.wallet.address";
const WALLET_KEY = "rwasplash.wallet.id";
const listeners = new Set<() => void>();
const memory: Record<string, string | null> = {}; // fallback when localStorage is blocked

function readKey(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return memory[key] ?? null;
  }
}

function writeKey(key: string, value: string | null) {
  memory[key] = value;
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch {
    // Private mode or storage disabled: keep the in-memory value only.
  }
}

export function getStoredAddress(): string | null {
  return readKey(STORAGE_KEY);
}

export function getStoredWalletId(): string | null {
  return readKey(WALLET_KEY);
}

function setStored(address: string | null, walletId: string | null) {
  writeKey(WALLET_KEY, walletId);
  writeKey(STORAGE_KEY, address);
  listeners.forEach((l) => l());
}

export function subscribeAddress(listener: () => void) {
  listeners.add(listener);
  const onStorage = (e: StorageEvent) => (e.key === STORAGE_KEY || e.key === WALLET_KEY) && listener();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

/** Display name of a wallet id ("Varial (formerly Freighter)", "Albedo", ...); the stored wallet by default. */
export function walletName(id: string | null = getStoredWalletId()): string {
  if (!id) return "your wallet";
  if (id === PASSKEY_WALLET_ID) return "your passkey";
  return WALLETS.find((w) => w.id === id)?.name ?? id;
}

// ---------------------------------------------------------------- actions

function errorMessage(e: unknown): string {
  if (e && typeof e === "object" && "message" in e) return String((e as { message: unknown }).message);
  return String(e);
}

function errorCode(e: unknown): number | undefined {
  const code = e && typeof e === "object" && "code" in e ? Number((e as { code: unknown }).code) : undefined;
  return Number.isFinite(code) ? code : undefined;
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
  return new WalletError(errorMessage(e), errorCode(e));
}

/** Points the kit at the stored wallet (or the default) before a call. */
async function kitForStoredWallet() {
  const loaded = await loadKit();
  const id = getStoredWalletId() ?? DEFAULT_WALLET_ID;
  loaded.kit.setWallet(id);
  return { ...loaded, id };
}

/**
 * Opens the wallet picker, then the chosen wallet is asked for its address;
 * both are remembered. Resolves null when the user closes the picker.
 * `warning` is set when the wallet reports a network other than Testnet.
 */
export async function connectWallet(): Promise<{ address: string; walletId: string; warning?: string } | null> {
  const { kit } = await loadKit();
  let address: string;
  try {
    ({ address } = await kit.authModal());
  } catch (e) {
    const msg = errorMessage(e);
    if (errorCode(e) === -1 && /closed the modal/i.test(msg)) return null;
    if (/not connected|not installed|not available/i.test(msg)) {
      let name = "The wallet";
      try {
        name = walletName(kit.selectedModule.productId);
      } catch {
        // No module selected yet.
      }
      throw new Error(`${name} wallet not found. Install it or pick another wallet, then try again.`);
    }
    throw walletError(e);
  }
  const walletId = kit.selectedModule.productId;
  setStored(address, walletId);
  return { address, walletId, warning: await networkWarning() };
}

/** A passkey smart account (C address) is now the connected account. */
export function rememberPasskey(address: string) {
  setStored(address, PASSKEY_WALLET_ID);
}

export const usingPasskey = () => getStoredWalletId() === PASSKEY_WALLET_ID;

export async function disconnectWallet() {
  const wasPasskey = usingPasskey();
  setStored(null, null);
  if (wasPasskey) {
    await disconnectPasskey();
    return;
  }
  try {
    const { kit } = await loadKit();
    await kit.disconnect();
  } catch {
    // Nothing to clean up in the kit.
  }
}

/**
 * "<Wallet> is not on Testnet. Switch <Wallet> to Testnet." when the stored
 * wallet can report its network and it is not Testnet, else undefined.
 * Wallets that cannot report it (xBull, Albedo, LOBSTR, Hana, Rabet) are
 * always asked to sign for Testnet instead.
 */
export async function networkWarning(): Promise<string | undefined> {
  if (usingPasskey()) return undefined; // the passkey kit is built for Testnet only
  try {
    const { kit, id, testnet } = await kitForStoredWallet();
    if (!REPORTS_NETWORK.has(id)) return undefined;
    const { networkPassphrase } = await kit.getNetwork();
    if (networkPassphrase !== testnet) {
      const name = walletName(id);
      return `${name} is not on Testnet. Switch ${name.replace(/ \(formerly .*\)$/, "")} to Testnet.`;
    }
  } catch {
    // Wallet locked or missing: signing will report it.
  }
  return undefined;
}

/** Signs a transaction XDR with the stored wallet, always for Testnet. */
export async function signTransaction(xdr: string, address: string): Promise<string> {
  const { kit, testnet } = await kitForStoredWallet();
  const warning = await networkWarning();
  if (warning) throw new Error(warning);
  try {
    const { signedTxXdr } = await kit.signTransaction(xdr, { networkPassphrase: testnet, address });
    return signedTxXdr;
  } catch (e) {
    throw walletError(e);
  }
}
