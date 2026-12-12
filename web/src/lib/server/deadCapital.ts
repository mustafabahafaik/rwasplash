// "Dead capital on Stellar": how much Etherfuse USTRY exists on Stellar
// mainnet and how much of it sits in Soroban contracts or AMM pools.
// Read from Horizon on the server, cached in memory for 10 minutes. Any
// Horizon failure falls back to the snapshot in data/dead-capital.json; a
// failure is never cached, so the next request tries Horizon again.
import "server-only";
import snapshot from "@/data/dead-capital.json";
import type { DeadCapital } from "@/lib/deadCapitalTypes";

/**
 * Etherfuse USTRY on Stellar mainnet. Verified 2026-12-12: the issuer
 * account's home_domain is etherfuse.com and
 * https://etherfuse.com/.well-known/stellar.toml lists USTRY with it.
 */
export const USTRY_ISSUER = "GCRYUGD5NVARGXT56XEZI5CIFCQETYHAPQQTHO2O3IQZTHDH4LATMYWC";
const HORIZON = "https://horizon.stellar.org";
/** Approximate USTRY price used for the dollar conversion (CLAUDE.md: ~$1.07). */
export const USTRY_PRICE_USD = 1.07;
const TTL_MS = 10 * 60 * 1000;
const TIMEOUT_MS = 6_000;

type HorizonAsset = {
  balances?: { authorized?: string; authorized_to_maintain_liabilities?: string; unauthorized?: string };
  claimable_balances_amount?: string;
  liquidity_pools_amount?: string;
  contracts_amount?: string;
};

const g = globalThis as typeof globalThis & { __deadCapital?: { at: number; data: DeadCapital } };

export function snapshotDeadCapital(): DeadCapital {
  return {
    source: "snapshot",
    asOf: snapshot.asOf,
    issuedUsd: snapshot.ustryOnStellarUsd,
    defiUsd: snapshot.ustryInStellarDefiUsd,
    sourceLabel: snapshot.source,
    sourceUrl: snapshot.sourceUrl,
    note: snapshot.note,
  };
}

const num = (v: string | undefined) => {
  const n = Number(v ?? "0");
  if (!Number.isFinite(n) || n < 0) throw new Error(`Unexpected Horizon amount: ${v}`);
  return n;
};

async function fetchLive(): Promise<DeadCapital> {
  const url = `${HORIZON}/assets?asset_code=USTRY&asset_issuer=${USTRY_ISSUER}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), cache: "no-store" });
  if (!res.ok) throw new Error(`Horizon answered ${res.status}`);
  const body = (await res.json()) as { _embedded?: { records?: HorizonAsset[] } };
  const a = body._embedded?.records?.[0];
  if (!a) throw new Error("Horizon has no USTRY record for the Etherfuse issuer");

  const contracts = num(a.contracts_amount);
  const pools = num(a.liquidity_pools_amount);
  // Total supply = every place a classic asset can sit.
  const supply =
    num(a.balances?.authorized) +
    num(a.balances?.authorized_to_maintain_liabilities) +
    num(a.balances?.unauthorized) +
    num(a.claimable_balances_amount) +
    pools +
    contracts;
  if (supply <= 0) throw new Error("Horizon reports zero USTRY supply");

  return {
    source: "live",
    asOf: new Date().toISOString(),
    issuedUsd: supply * USTRY_PRICE_USD,
    defiUsd: (contracts + pools) * USTRY_PRICE_USD,
    units: { supply, contracts, pools },
    priceUsd: USTRY_PRICE_USD,
    sourceLabel: "Stellar mainnet Horizon",
    sourceUrl: `https://stellar.expert/explorer/public/asset/USTRY-${USTRY_ISSUER}`,
    note:
      "In DeFi = USTRY held by Soroban contracts plus AMM liquidity pools. Contract balances can include " +
      "lending pools, vaults and smart wallets.",
  };
}

/** Live numbers (cached 10 min), or the snapshot when Horizon fails. */
export async function getDeadCapital(): Promise<DeadCapital> {
  const hit = g.__deadCapital;
  if (hit && Date.now() - hit.at < TTL_MS) return hit.data;
  try {
    const data = await fetchLive();
    g.__deadCapital = { at: Date.now(), data };
    return data;
  } catch (e) {
    console.error("dead capital: Horizon read failed, using the snapshot:", e);
    return snapshotDeadCapital();
  }
}
