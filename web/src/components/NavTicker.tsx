"use client";

import { useEffect, useState } from "react";
import { config } from "@/lib/config";
import { ago, demoNow, secs } from "@/lib/demoClock";
import { getNav, type Nav } from "@/lib/stellar";
import { REFRESHING_NAV, useNavKeepalive } from "@/hooks/useNavKeepalive";

export default function NavTicker() {
  const [nav, setNav] = useState<(Nav & { now: number }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const refreshing = useNavKeepalive(nav ? secs(nav.asOf) : undefined, nav?.now, () => setReloadKey((k) => k + 1));

  useEffect(() => {
    if (!config.contracts.etherfuse) return;
    let alive = true;
    const load = async () => {
      try {
        const [n, now] = await Promise.all([getNav(), demoNow()]);
        if (alive) {
          setNav({ ...n, now });
          setError(null);
        }
      } catch (e) {
        if (alive) setError(String(e));
      }
    };
    load();
    const t = setInterval(load, 15_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [reloadKey]);

  if (!config.contracts.etherfuse) {
    return <p className="text-sm text-neutral-500">Contracts not deployed yet: run scripts/deploy-testnet.sh</p>;
  }
  if (error) return <p className="text-sm text-red-400">NAV read failed: {error}</p>;
  if (!nav) return <p className="text-sm text-neutral-500">Reading NAV from testnet…</p>;

  return (
    <div className="flex items-baseline gap-3">
      <span className="text-sm text-neutral-400">USTRY NAV (testnet)</span>
      <span className="font-mono text-2xl">${nav.nav.toFixed(4)}</span>
      <span className="text-xs text-neutral-500">updated {ago(secs(nav.asOf), nav.now)} (demo clock)</span>
      {refreshing && <span className="text-xs text-amber-400">{REFRESHING_NAV}</span>}
    </div>
  );
}
