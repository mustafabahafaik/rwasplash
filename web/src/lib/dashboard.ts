// Read-only data for the /app balance panel. Nothing is signed.
import { Asset, rpc } from "@stellar/stellar-sdk";
import { config, DECIMALS, SHARE_DECIMALS } from "./config";
import {
  modeTag,
  tagOf,
  usdcClient,
  ustryClient,
  vaultClient,
  view,
  type ModeTag,
  type RequestStatusTag,
} from "./contracts";
import { fromUnits } from "./format";
import { accountExists, trustlineBalance } from "./ledger";

const server = new rpc.Server(config.rpcUrl);

/** One open queue request of the user. */
export type QueueRequest = {
  id: bigint;
  status: RequestStatusTag;
  shares: bigint;
  /** Value at request time (the payout cap), 7 decimals. */
  valueAtRequest: bigint;
  /** Final payout once settled, 7 decimals. */
  payout: bigint;
  requestedAt: Date;
};

export type Campaign = {
  /** Running right now. */
  active: boolean;
  /** The latest campaign is closed. */
  closed: boolean;
  /** A campaign was ever funded. */
  exists: boolean;
  epochId: number;
  /** Budget in spUSD shares (10 decimals). */
  budget: bigint;
  distributed: bigint;
  start: Date;
  end: Date;
  /** Days until the end on the vault clock (0 when ended). */
  daysLeft: number;
};

export type MyRewards = {
  /** All in spUSD shares (10 decimals). */
  accrued: bigint;
  vesting: bigint;
  vested: bigint;
  unvested: bigint;
  released: bigint;
  vestStart: Date | null;
  vestEnd: Date | null;
  /** Share of the current schedule unlocked by time, 0..1. */
  progress: number;
};

export type Dashboard = {
  accountExists: boolean;
  hasTrustline: boolean;
  /** Wallet USDC, in dollars. */
  usdc: number;
  /** spUSD shares held. */
  shares: number;
  /** USDC value of those shares at the vault's accepted NAV. */
  sharesValue: number;
  /** Last NAV the vault accepted (it may differ from what the oracle publishes). */
  nav: number;
  navAsOf: Date;
  navFresh: boolean;
  mode: ModeTag;
  /** Instant-exit USDC still available today, whole vault. */
  vaultRemainingToday: number;
  /** Instant-exit USDC this user can still take today (user cap, vault cap and buffer). */
  userRemainingToday: number;
  /** Per-user daily cap. */
  userCap: number;
  /** Guardian pause: deposits and instant exits stopped (the queue never). */
  paused: boolean;
  /** Vault clock (the oracle's demo clock in demo builds). */
  now: Date;
  /** Dollars per 1 spUSD at the accepted NAV. */
  sharePrice: number;
  queue: { pendingCount: number; minRequest: bigint; maxOpen: number };
  requests: QueueRequest[];
  campaign: Campaign;
  rewards: MyRewards;
  updatedAt: Date;
  /** Exact on-chain integers for the forms (7 decimals, shares 10). */
  raw: { usdc: bigint; shares: bigint; sharesValue: bigint; userRemainingToday: bigint };
};

const assetPromises = new Map<string, Promise<Asset>>();

/** The classic asset behind a Stellar Asset Contract (its SEP-41 name is "CODE:ISSUER"). */
function sacAsset(key: string, load: () => ReturnType<typeof usdcClient>): Promise<Asset> {
  let p = assetPromises.get(key);
  if (!p) {
    p = (async () => {
      const name = await view((await load()).name());
      const [code, issuer] = name.split(":");
      return new Asset(code, issuer);
    })();
    p.catch(() => assetPromises.delete(key));
    assetPromises.set(key, p);
  }
  return p;
}

export const usdcAsset = () => sacAsset("usdc", () => usdcClient());
export const ustryAsset = () => sacAsset("ustry", () => ustryClient());

/** 1,000 spUSD: priced once per refresh to convert share amounts to dollars. */
const PRICE_PROBE = BigInt(10) ** BigInt(SHARE_DECIMALS + 3);
const DAY = 86_400;

const toDate = (secs: bigint) => new Date(Number(secs) * 1000);

export async function loadDashboard(address: string): Promise<Dashboard> {
  const vault = await vaultClient();
  // A passkey smart account is a contract (C address): no classic account and
  // no trustline; its USDC balance is read straight from the USDC contract.
  const smart = address.startsWith("C");
  const [exists, nav, buffer, userLeft, shares, paused, queue, requests, rewardInfo, mine, probe] = await Promise.all([
    smart ? Promise.resolve(true) : accountExists(server, address),
    view(vault.nav_info()),
    view(vault.buffer_info()),
    view(vault.user_remaining_today({ user: address })),
    view(vault.balance({ account: address })),
    view(vault.paused()),
    view(vault.queue_info()),
    view(vault.user_requests({ user: address })),
    view(vault.reward_info()),
    view(vault.user_rewards({ user: address })),
    view(vault.value_of({ shares: PRICE_PROBE })),
  ]);
  const [usdc, value] = await Promise.all([
    smart
      ? usdcClient().then((c) => view(c.balance({ id: address })))
      : exists
        ? usdcAsset().then((a) => trustlineBalance(server, address, a))
        : Promise.resolve(null),
    shares > BigInt(0) ? view(vault.value_of({ shares })) : Promise.resolve(BigInt(0)),
  ]);

  const now = Number(nav.now);
  const start = Number(mine.vest_start);
  const end = Number(mine.vest_end);
  const progress = end > start ? Math.min(1, Math.max(0, (now - start) / (end - start))) : mine.vesting > BigInt(0) ? 1 : 0;

  return {
    accountExists: exists,
    hasTrustline: usdc !== null,
    usdc: fromUnits(usdc ?? BigInt(0), DECIMALS),
    shares: fromUnits(shares, SHARE_DECIMALS),
    sharesValue: fromUnits(value, DECIMALS),
    nav: fromUnits(nav.nav, DECIMALS),
    navAsOf: new Date(Number(nav.as_of) * 1000),
    navFresh: nav.fresh,
    mode: modeTag(nav.mode),
    vaultRemainingToday: fromUnits(buffer.remaining_today, DECIMALS),
    userRemainingToday: fromUnits(userLeft, DECIMALS),
    userCap: fromUnits(buffer.user_cap, DECIMALS),
    paused,
    now: toDate(nav.now),
    sharePrice: fromUnits(probe, DECIMALS) / fromUnits(PRICE_PROBE, SHARE_DECIMALS),
    queue: {
      pendingCount: Number(queue.pending_count),
      minRequest: queue.min_request,
      maxOpen: queue.max_open_per_user,
    },
    requests: requests.map((r) => ({
      id: r.id,
      status: tagOf(r.status),
      shares: r.shares,
      valueAtRequest: r.value_at_request,
      payout: r.payout,
      requestedAt: toDate(r.requested_at),
    })),
    campaign: {
      active: rewardInfo.active,
      closed: rewardInfo.closed,
      exists: !!rewardInfo.sponsor,
      epochId: rewardInfo.epoch_id,
      budget: rewardInfo.budget,
      distributed: rewardInfo.distributed,
      start: toDate(rewardInfo.start),
      end: toDate(rewardInfo.end),
      daysLeft: Math.max(0, (Number(rewardInfo.end) - now) / DAY),
    },
    rewards: {
      accrued: mine.accrued,
      vesting: mine.vesting,
      vested: mine.vested,
      unvested: mine.unvested,
      released: mine.released,
      vestStart: start > 0 ? toDate(mine.vest_start) : null,
      vestEnd: end > 0 ? toDate(mine.vest_end) : null,
      progress,
    },
    updatedAt: new Date(),
    raw: { usdc: usdc ?? BigInt(0), shares, sharesValue: value, userRemainingToday: userLeft },
  };
}
