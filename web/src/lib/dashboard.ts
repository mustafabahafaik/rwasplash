// Read-only data for the /app balance panel. Nothing is signed.
import { Asset, rpc } from "@stellar/stellar-sdk";
import { config, DECIMALS, SHARE_DECIMALS } from "./config";
import { modeTag, usdcClient, vaultClient, view, type ModeTag } from "./contracts";
import { fromUnits } from "./format";
import { accountExists, trustlineBalance } from "./ledger";

const server = new rpc.Server(config.rpcUrl);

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
  updatedAt: Date;
  /** Exact on-chain integers for the forms (7 decimals, shares 10). */
  raw: { usdc: bigint; shares: bigint; sharesValue: bigint; userRemainingToday: bigint };
};

let usdcAssetPromise: Promise<Asset> | null = null;

/** The classic asset behind the USDC Stellar Asset Contract (its name is "CODE:ISSUER"). */
export function usdcAsset(): Promise<Asset> {
  if (!usdcAssetPromise) {
    usdcAssetPromise = (async () => {
      const name = await view((await usdcClient()).name());
      const [code, issuer] = name.split(":");
      return new Asset(code, issuer);
    })();
    usdcAssetPromise.catch(() => (usdcAssetPromise = null));
  }
  return usdcAssetPromise;
}

export async function loadDashboard(address: string): Promise<Dashboard> {
  const vault = await vaultClient();
  const [exists, nav, buffer, userLeft, shares] = await Promise.all([
    accountExists(server, address),
    view(vault.nav_info()),
    view(vault.buffer_info()),
    view(vault.user_remaining_today({ user: address })),
    view(vault.balance({ account: address })),
  ]);
  const [usdc, value] = await Promise.all([
    exists ? usdcAsset().then((a) => trustlineBalance(server, address, a)) : Promise.resolve(null),
    shares > BigInt(0) ? view(vault.value_of({ shares })) : Promise.resolve(BigInt(0)),
  ]);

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
    updatedAt: new Date(),
    raw: { usdc: usdc ?? BigInt(0), shares, sharesValue: value, userRemainingToday: userLeft },
  };
}
