// Read-only data for /usage: vault-wide usage (no wallet needed) and the
// connected buyer's classic balances. Nothing is signed here.
import { rpc } from "@stellar/stellar-sdk";
import { config, DECIMALS } from "./config";
import { vaultClient, view, type BuyInfo } from "./contracts";
import { ustryAsset, usdcAsset } from "./dashboard";
import { fromUnits } from "./format";
import { accountExists, trustlineBalance } from "./ledger";

const server = new rpc.Server(config.rpcUrl);
const DAY = 86_400;

export type VaultUsage = {
  /** Total assets (TVL) at the accepted NAV, dollars. */
  tvl: number;
  /** USTRY held by the vault (units) and its dollar value. */
  ustry: number;
  ustryValue: number;
  /** Liquid USDC not reserved for queue claims. */
  buffer: number;
  nav: number;
  buys: number;
  uniqueBuyers: number;
  usdcVolume: number;
  ustryVolume: number;
  buy: BuyInfo;
  campaign: {
    exists: boolean;
    active: boolean;
    closed: boolean;
    budgetUsd: number;
    distributedUsd: number;
    daysLeft: number;
    end: Date;
  };
  updatedAt: Date;
};

export async function loadUsage(): Promise<VaultUsage> {
  const vault = await vaultClient();
  const [tvl, book, nav, stats, buy, rewards] = await Promise.all([
    view(vault.total_assets()),
    view(vault.accounting()),
    view(vault.nav_info()),
    view(vault.usage_stats()),
    view(vault.buy_info()),
    view(vault.reward_info()),
  ]);
  const shareValue = async (shares: bigint) =>
    shares > BigInt(0) ? fromUnits(await view(vault.value_of({ shares })), DECIMALS) : 0;
  const distributed = rewards.distributed > rewards.budget ? rewards.budget : rewards.distributed;
  const [budgetUsd, distributedUsd] = await Promise.all([shareValue(rewards.budget), shareValue(distributed)]);

  const navNum = fromUnits(nav.nav, DECIMALS);
  const ustry = fromUnits(book.ustry, DECIMALS);
  return {
    tvl: fromUnits(tvl, DECIMALS),
    ustry,
    ustryValue: ustry * navNum,
    buffer: fromUnits(book.usdc - book.reserved, DECIMALS),
    nav: navNum,
    buys: Number(stats.buys),
    uniqueBuyers: Number(stats.unique_buyers),
    usdcVolume: fromUnits(stats.usdc_volume, DECIMALS),
    ustryVolume: fromUnits(stats.ustry_volume, DECIMALS),
    buy,
    campaign: {
      exists: !!rewards.sponsor,
      active: rewards.active,
      closed: rewards.closed,
      budgetUsd,
      distributedUsd,
      daysLeft: Math.max(0, (Number(rewards.end) - Number(nav.now)) / DAY),
      end: new Date(Number(rewards.end) * 1000),
    },
    updatedAt: new Date(),
  };
}

export type BuyerState = {
  accountExists: boolean;
  /** null = no trustline. 7 decimals. */
  usdc: bigint | null;
  ustry: bigint | null;
  ustryAsset: { code: string; issuer: string };
};

export async function loadBuyer(address: string): Promise<BuyerState> {
  const [exists, ustry] = await Promise.all([accountExists(server, address), ustryAsset()]);
  const asset = { code: ustry.getCode(), issuer: ustry.getIssuer() ?? "" };
  if (!exists) return { accountExists: false, usdc: null, ustry: null, ustryAsset: asset };
  const usdc = await usdcAsset();
  const [usdcBal, ustryBal] = await Promise.all([
    trustlineBalance(server, address, usdc),
    trustlineBalance(server, address, ustry),
  ]);
  return { accountExists: true, usdc: usdcBal, ustry: ustryBal, ustryAsset: asset };
}
