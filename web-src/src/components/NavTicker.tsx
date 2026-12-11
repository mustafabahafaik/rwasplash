"use client";

import { useEffect, useState } from "react";
import { config } from "@/lib/config";
import { getNav, type Nav } from "@/lib/stellar";

export default function NavTicker() {
  const [nav, setNav] = useState<Nav | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!config.contracts.etherfuse) return;
    let alive = true;
    const load = async () => {
      try {
        const n = await getNav();
        if (alive) {
          setNav(n);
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
  }, []);

  if (!config.contracts.etherfuse) {
    return <p className="text-sm text-neutral-500">Contracts not deployed yet: run scripts/deploy-testnet.sh</p>;
  }
  if (error) return <p className="text-sm text-red-400">NAV read failed: {error}</p>;
  if (!nav) return <p className="text-sm text-neutral-500">Reading NAV from testnet…</p>;

  return (
    <div className="flex items-baseline gap-3">
      <span className="text-sm text-neutral-400">USTRY NAV (testnet)</span>
      <span className="font-mono text-2xl">${nav.nav.toFixed(4)}</span>
      <span className="text-xs text-neutral-500">as of {nav.asOf.toLocaleString()}</span>
    </div>
  );
}
