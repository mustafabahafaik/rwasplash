"use client";

import { useEffect, useState } from "react";
import { config } from "@/lib/config";
import { friendlyError } from "@/lib/errors";
import { amount, usd } from "@/lib/format";
import { loadUsage, type VaultUsage } from "@/lib/usage";
import BuyUstryBox from "./BuyUstryBox";

const REFRESH_MS = 15_000;

function Stat({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="card rounded-xl border border-neutral-800 p-4">
      <p className="text-sm text-neutral-500">{label}</p>
      <p className="mt-1 font-mono text-2xl">{value}</p>
      {sub && <p className="mt-1 text-xs text-neutral-500">{sub}</p>}
    </div>
  );
}

/** "RWASplash usage (testnet)" plus the buy box; a purchase refreshes the numbers right away. */
export default function UsageDashboard() {
  const [refreshKey, setRefreshKey] = useState(0);
  const [data, setData] = useState<VaultUsage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!config.contracts.vault) return;
    let alive = true;
    const load = async () => {
      try {
        const d = await loadUsage();
        if (alive) {
          setData(d);
          setError(null);
        }
      } catch (e) {
        if (alive) setError(friendlyError(e));
      }
    };
    load();
    const t = setInterval(load, REFRESH_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [refreshKey]);

  if (!config.contracts.vault) {
    return <p className="text-sm text-neutral-500">Vault not deployed yet: run scripts\deploy-vault.ps1</p>;
  }

  const c = data?.campaign;
  const campaignText = !c
    ? "-"
    : !c.exists
      ? "No campaign yet"
      : c.active
        ? `Active · ${c.daysLeft.toFixed(1)} days left (demo clock)`
        : c.closed
          ? "Closed"
          : "Ended, waiting to be closed";

  return (
    <>
      <section className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="text-2xl font-semibold">RWASplash usage (testnet)</h2>
          <span className="text-xs text-neutral-500">
            {data ? `Updated ${data.updatedAt.toLocaleTimeString("en-US")} · every 15 s` : "Reading testnet…"}
          </span>
        </div>
        {error && <p className="text-sm text-red-400">Could not read the vault: {error}</p>}
        <div className="grid gap-3 sm:grid-cols-3">
          <Stat label="Total value locked" value={data ? usd(data.tvl) : "…"} sub="vault total assets at the accepted NAV" />
          <Stat
            label="USTRY held by the vault"
            value={data ? amount(data.ustry) : "…"}
            sub={data ? `${usd(data.ustryValue)} at NAV $${data.nav.toFixed(4)}` : undefined}
          />
          <Stat label="USDC buffer" value={data ? usd(data.buffer) : "…"} sub="liquid, not reserved for queue claims" />
          <Stat
            label="USTRY purchases"
            value={data ? data.buys.toLocaleString("en-US") : "…"}
            sub={data ? `${data.uniqueBuyers.toLocaleString("en-US")} distinct buyer${data.uniqueBuyers === 1 ? "" : "s"}` : undefined}
          />
          <Stat label="USDC volume" value={data ? usd(data.usdcVolume) : "…"} sub="paid in by buyers" />
          <Stat label="USTRY volume" value={data ? amount(data.ustryVolume) : "…"} sub="sent out to buyers" />
        </div>
        <div className="card rounded-xl border border-neutral-800 p-4 text-sm">
          <p className="text-neutral-500">Savings campaign</p>
          <p className="mt-1">
            <span className={c?.active ? "text-emerald-400" : "text-neutral-300"}>{campaignText}</span>
            {c?.exists && (
              <span className="text-neutral-400">
                {" "}
                · budget {usd(c.budgetUsd)} · streamed to savers {usd(c.distributedUsd)}
              </span>
            )}
          </p>
        </div>
      </section>

      <BuyUstryBox buy={data?.buy ?? null} onBought={() => setRefreshKey((k) => k + 1)} />
    </>
  );
}
