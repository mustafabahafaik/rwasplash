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

/** Unit enum variant: `{ tag }` from the spec decoder, or a bare string. */
export type RawTag<T extends string> = { tag: T } | T;
export const tagOf = <T extends string>(v: RawTag<T>): T => (typeof v === "string" ? v : v.tag);

export type RequestStatusTag = "Pending" | "Settled" | "Claimed";

export interface WithdrawRequest {
  id: bigint;
  owner: string;
  /** spUSD in escrow (burned at settlement). */
  shares: bigint;
  /** USDC value at request time: the cap on the payout. */
  value_at_request: bigint;
  requested_at: bigint;
  status: RawTag<RequestStatusTag>;
  /** min(value at request, value at settlement); 0 until settled. */
  payout: bigint;
  settled_at: bigint;
}

export interface QueueInfo {
  head: bigint;
  next_id: bigint;
  pending_count: bigint;
  pending_usdc: bigint;
  reserved_usdc: bigint;
  reserved_claims: bigint;
  escrowed_shares: bigint;
  buffer: bigint;
  min_request: bigint;
  max_open_per_user: number;
  paused: boolean;
}

/** Reward amounts are vault shares (spUSD, 10 decimals). */
export interface RewardInfo {
  active: boolean;
  closed: boolean;
  epoch_id: number;
  sponsor?: string | null;
  budget: bigint;
  sponsor_shares: bigint;
  distributed: bigint;
  rate_per_day: bigint;
  start: bigint;
  end: bigint;
  reserve: bigint;
  reserve_total: bigint;
  user_supply: bigint;
  reward_per_share: bigint;
  funded_total: bigint;
  released_total: bigint;
  forfeited_total: bigint;
  fee_hwm: bigint;
}

export interface UserRewards {
  /** Earned, not yet claimed into vesting. */
  accrued: bigint;
  /** In the vesting schedule, not yet released. */
  vesting: bigint;
  /** Releasable now. */
  vested: bigint;
  /** Still locked. */
  unvested: bigint;
  released: bigint;
  vest_start: bigint;
  vest_end: bigint;
}

/** Internal accounting (never derived from token balances). */
export interface Book {
  usdc: bigint;
  ustry: bigint;
  reserved: bigint;
  pending: bigint;
}

export interface BuyInfo {
  /** USDC per 1 USTRY (NAV + spread, rounded up), 7 decimals. */
  price: bigint;
  nav: bigint;
  spread_bps: number;
  daily_cap: bigint;
  used_today: bigint;
  remaining_today: bigint;
  ustry_available: bigint;
  min_buy: bigint;
  /** A purchase is possible right now. */
  open: boolean;
}

export interface UsageStats {
  buys: bigint;
  usdc_volume: bigint;
  ustry_volume: bigint;
  unique_buyers: bigint;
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
  paused(opts?: Opts): Tx<boolean>;
  accounting(opts?: Opts): Tx<Book>;
  buy_info(opts?: Opts): Tx<BuyInfo>;
  /** USTRY that `usdc_amount` buys at NAV + 15 bps (rounded down). */
  preview_buy(args: { usdc_amount: bigint }, opts?: Opts): Tx<bigint>;
  usage_stats(opts?: Opts): Tx<UsageStats>;
  buy_ustry(args: { buyer: string; usdc_amount: bigint; min_ustry_out: bigint }, opts?: Opts): Tx<bigint>;
  queue_info(opts?: Opts): Tx<QueueInfo>;
  /** Open (pending or settled, unclaimed) requests of `user`, oldest first. */
  user_requests(args: { user: string }, opts?: Opts): Tx<WithdrawRequest[]>;
  request_withdraw(args: { user: string; shares: bigint }, opts?: Opts): Tx<bigint>;
  /** Permissionless: settle up to `max_items` pending requests, FIFO. Returns the number settled. */
  process_queue(args: { max_items: number }, opts?: Opts): Tx<number>;
  /** Owner only: pay a settled request. */
  claim(args: { id: bigint }, opts?: Opts): Tx<bigint>;
  reward_info(opts?: Opts): Tx<RewardInfo>;
  user_rewards(args: { user: string }, opts?: Opts): Tx<UserRewards>;
  /** Move accrued rewards into the 90-day vesting schedule. Returns shares added. */
  claim_rewards(args: { user: string }, opts?: Opts): Tx<bigint>;
  /** Transfer vested reward shares to the user. Returns shares released. */
  release(args: { user: string }, opts?: Opts): Tx<bigint>;
  /** Sponsor deposits USDC as a reward campaign over `duration_secs`. Returns the epoch id. */
  fund_epoch(args: { sponsor: string; usdc_amount: bigint; duration_secs: bigint }, opts?: Opts): Tx<number>;
  /** Permissionless, after the campaign end. Returns shares sent back to the sponsor. */
  close_epoch(opts?: Opts): Tx<bigint>;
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

export const ustryClient = (signer?: SignerOptions) => client<TokenContract>(config.contracts.ustry, signer);

/** Simulate a view call and return its decoded result. */
export async function view<T>(tx: Tx<T>): Promise<T> {
  return (await tx).result;
}

export const modeTag = (m: RawMode): ModeTag => (typeof m === "string" ? m : m.tag);
