"use client";

import { useEffect, useState } from "react";
import { config } from "@/lib/config";
import { aheadDays, demoNow } from "@/lib/demoClock";

/** Top-bar badge: how far the demo clock (MockEtherfuse.now()) runs ahead of real time. */
export default function DemoClockLine() {
  const [days, setDays] = useState<number | null>(null);

  useEffect(() => {
    if (!config.contracts.etherfuse) return;
    let alive = true;
    const load = async () => {
      try {
        const now = await demoNow();
        if (alive) setDays(aheadDays(now));
      } catch {
        // Keep the last value; the line is informational.
      }
    };
    load();
    const t = setInterval(load, 15_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);

  // A small badge in the top bar (wide screens; the demo panel says the same on phones).
  return (
    <span
      className="hidden items-center gap-1.5 rounded-[2px] border border-neutral-800 px-2 py-1 text-xs text-neutral-500 md:inline-flex"
      title="MockEtherfuse.now() minus real time"
    >
      Demo clock
      <span className="min-w-[8ch] font-mono text-neutral-300">
        {days === null ? "…" : days > 0 ? `+${days} day${days === 1 ? "" : "s"}` : "in step"}
      </span>
    </span>
  );
}
