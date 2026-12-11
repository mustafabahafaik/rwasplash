// Typed contract clients built at runtime from the on-chain contract spec
// (contract.Client.from), so no generated bindings package has to be built.
// Each method returns an AssembledTransaction that is already simulated:
// read `.result` for views, or sign and send it for writes.
import { contract } from "@stellar/stellar-sdk";
import { config } from "./config";

type Tx<T> = Promise<contract.AssembledTransaction<T>>;
type Opts = contract.MethodOptions;

/** SEP-41 token interface; the USDC Stellar Asset Contract adds `mint`. */
export interface TokenContract {
  balance(args: { id: string }, opts?: Opts): Tx<bigint>;
  decimals(opts?: Opts): Tx<number>;
  name(opts?: Opts): Tx<string>;
  symbol(opts?: Opts): Tx<string>;
  mint(args: { to: string; amount: bigint }, opts?: Opts): Tx<void>;
}

/** Contract enums with unit variants decode as `{ tag }`. */
export type ModeTag = "Normal" | "ExitOnly";
export type RawMode = { tag: ModeTag } | ModeTag;

export interface NavInfo {
  nav: bigint;
  as_of: bigint;
  fresh: boolean;
  oracle_nav: bigint;
  oracle_as_of: bigint;
  mode: RawMode;
  now: bigint;
}

export interface BufferInfo {
  buffer: bigint;
  target: bigint;
  daily_cap: bigint;
  used_today: bigint;
  remaining_today: bigint;
  user_cap: bigint;
}

export interface VaultContract {
  /** spUSD share balance (10 decimals). OpenZeppelin names the argument `account`. */
  balance(args: { account: string }, opts?: Opts): Tx<bigint>;
  total_supply(opts?: Opts): Tx<bigint>;
  total_assets(opts?: Opts): Tx<bigint>;
  /** USDC value (7 decimals) of `shares` at the last accepted NAV. */
  value_of(args: { shares: bigint }, opts?: Opts): Tx<bigint>;
  mode(opts?: Opts): Tx<RawMode>;
  nav_info(opts?: Opts): Tx<NavInfo>;
  buffer_info(opts?: Opts): Tx<BufferInfo>;
  user_remaining_today(args: { user: string }, opts?: Opts): Tx<bigint>;
  /** Shares a deposit of `usdc` would mint (upper bound). */
  preview_deposit(args: { usdc: bigint }, opts?: Opts): Tx<bigint>;
  /** USDC paid (after fee) and fee for an instant exit of `shares`. */
  preview_withdraw_instant(args: { shares: bigint }, opts?: Opts): Tx<{ usdc: bigint; fee: bigint }>;
  deposit(args: { user: string; usdc_amount: bigint; min_shares: bigint }, opts?: Opts): Tx<bigint>;
  withdraw_instant(args: { user: string; shares: bigint; min_out: bigint }, opts?: Opts): Tx<bigint>;
  /** Permissionless: pull the oracle NAV and accept or reject it (rejection does not panic). */
  sync_nav(opts?: Opts): Tx<{ tag: "Accepted" | "Unchanged" | "Rejected" }>;
}

export interface EtherfuseContract {
  nav(opts?: Opts): Tx<{ nav: bigint; as_of: bigint }>;
  /** Shared demo clock: ledger time + demo offset. */
  now(opts?: Opts): Tx<bigint>;
  /** nav_updater only. Unbounded on purpose: the vault must refuse absurd values. */
  set_nav(args: { nav: bigint; as_of: bigint }, opts?: Opts): Tx<void>;
  /** Demo builds, admin only: move the clock `days` forward and accrue NAV at `apr_bps`. */
  demo_advance(args: { days: number; apr_bps: number }, opts?: Opts): Tx<{ nav: bigint; as_of: bigint }>;
}

/** Signing options; omit them for read-only clients. */
export type SignerOptions = Pick<contract.ClientOptions, "publicKey" | "signTransaction">;

function make<T>(contractId: string) {
  if (!contractId) throw new Error("Contract id missing: check web/.env.local");
  return contract.Client.from<T>({
    contractId,
    networkPassphrase: config.networkPassphrase,
    rpcUrl: config.rpcUrl,
  });
}

// Read-only clients are cached: Client.from downloads the contract spec once.
const cache = new Map<string, Promise<unknown>>();
function cached<T>(contractId: string) {
  let p = cache.get(contractId) as ReturnType<typeof make<T>> | undefined;
  if (!p) {
    p = make<T>(contractId);
    p.catch(() => cache.delete(contractId));
    cache.set(contractId, p);
  }
  return p;
}

/** A signing client reuses the cached spec; only the signer options differ. */
async function client<T>(contractId: string, signer?: SignerOptions): Promise<contract.Client & T> {
  const base = await cached<T>(contractId);
  if (!signer) return base;
  return new contract.Client(base.spec, { ...base.options, ...signer }) as contract.Client & T;
}

export const vaultClient = (signer?: SignerOptions) => client<VaultContract>(config.contracts.vault, signer);

export const etherfuseClient = (signer?: SignerOptions) =>
  client<EtherfuseContract>(config.contracts.etherfuse, signer);

export const usdcClient = (signer?: SignerOptions) => client<TokenContract>(config.contracts.usdc, signer);

/** Simulate a view call and return its decoded result. */
export async function view<T>(tx: Tx<T>): Promise<T> {
  return (await tx).result;
}

export const modeTag = (m: RawMode): ModeTag => (typeof m === "string" ? m : m.tag);
