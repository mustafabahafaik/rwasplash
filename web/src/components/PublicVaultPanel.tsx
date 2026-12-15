"use client";

import { useEffect, useState } from "react";
import { ago } from "@/lib/demoClock";
import { friendlyError } from "@/lib/errors";
import { NAV_HELP } from "@/lib/copy";
import { usd, modeLabel } from "@/lib/format";
import { loadPublicVault, type PublicVault } from "@/lib/publicVault";
import { REFRESHING_NAV, useNavKeepalive } from "@/hooks/useNavKeepalive";

const REFRESH_MS = 15_000;

function Card({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0 card rounded-xl border border-neutral-800 p-6">
      <p className="text-xs uppercase tracking-wide text-neutral-500">{label}</p>
      <div className="mt-1">{children}</div>
    </div>
  );
}

/** Vault-wide numbers anyone can see, no wallet needed. Refreshes every 15 s and when `refreshKey` changes. */
export default function PublicVaultPanel({ refreshKey }: { refreshKey: number }) {
  const [v, setV] = useState<PublicVault | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const refreshing = useNavKeepalive(v?.navAsOf, v?.now, () => setReloadKey((k) => k + 1));

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const d = await loadPublicVault();
        if (alive) {
          setV(d);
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
  }, [refreshKey, reloadKey]);

  return (
    <section className="@container flex min-w-0 flex-col gap-3" aria-label="Vault on testnet">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-medium">The vault right now (testnet)</h2>
        <span className="text-xs text-neutral-500">Public data, no wallet needed · refreshes every 15 s</span>
      </div>
      {error && !v && <p className="text-sm text-danger">Could not read the vault: {error}</p>}
      <div className="grid gap-3 @sm:grid-cols-2 @3xl:grid-cols-3">
        <Card label="USTRY NAV (accepted)">
          <p className="font-mono text-2xl">{v ? `$${v.nav.toFixed(4)}` : "…"}</p>
          <p className="mt-1 text-xs text-neutral-500">{NAV_HELP}</p>
          {v && (
            <p className="mt-1 text-xs text-neutral-500">
              updated {ago(v.navAsOf, v.now)} (demo clock)
              {!v.navFresh && <span className="ml-1 text-warn">· stale</span>}
              {refreshing && <span className="ml-1 text-warn">· {REFRESHING_NAV}</span>}
            </p>
          )}
        </Card>
        <Card label="Total assets">
          <p className="font-mono text-2xl">{v ? usd(v.totalAssets) : "…"}</p>
          <p className="mt-1 text-xs text-neutral-500">USDC buffer + USTRY at the accepted NAV</p>
        </Card>
        <Card label="Vault mode">
          {v ? (
            <>
              <p className={`text-2xl font-medium ${v.mode === "Normal" ? "text-ok" : "text-danger"}`}>{modeLabel(v.mode)}</p>
              <p className="mt-1 text-xs text-neutral-500">
                {v.paused ? "Paused by the guardian: deposits and instant exits stopped" : v.mode === "Normal" ? "Deposits and exits open" : "Exits only, deposits closed"}
              </p>
            </>
          ) : (
            <p className="text-2xl">…</p>
          )}
        </Card>
        <Card label="Liquid buffer (USDC)">
          <p className="font-mono text-2xl">{v ? usd(v.buffer) : "…"}</p>
          {v && <p className="mt-1 text-xs text-neutral-500">target {usd(v.bufferTarget)} (8% of assets)</p>}
        </Card>
        <Card label="Instant exits left today">
          <p className="font-mono text-2xl">{v ? usd(v.remainingToday) : "…"}</p>
          {v && <p className="mt-1 text-xs text-neutral-500">of {usd(v.dailyCap)} daily cap (2% of assets)</p>}
        </Card>
      </div>
    </section>
  );
}
