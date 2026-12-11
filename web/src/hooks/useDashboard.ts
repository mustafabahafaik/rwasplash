"use client";

import { useEffect, useState } from "react";
import { loadDashboard, type Dashboard } from "@/lib/dashboard";
import { friendlyError } from "@/lib/errors";

const REFRESH_MS = 15_000;

/** Balance panel data for `address`, refreshed every 15 s and whenever `refreshKey` changes. */
export function useDashboard(address: string, refreshKey: number) {
  const [data, setData] = useState<{ address: string; d: Dashboard } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const d = await loadDashboard(address);
        if (alive) {
          setData({ address, d });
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
  }, [address, refreshKey]);

  // Never show the previous wallet's numbers after switching accounts.
  return { data: data?.address === address ? data.d : null, error };
}
