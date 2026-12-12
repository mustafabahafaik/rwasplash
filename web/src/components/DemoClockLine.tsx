"use client";

import { useEffect, useState } from "react";
import { config } from "@/lib/config";
import { aheadDays, demoNow } from "@/lib/demoClock";

/** Small grey line: how far the demo clock (MockEtherfuse.now()) runs ahead of real time. */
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

  return (
    <p className="min-h-4 text-xs text-neutral-500" title="MockEtherfuse.now() minus real time">
      {days === null
        ? ""
        : days > 0
          ? `Demo clock: +${days} day${days === 1 ? "" : "s"} ahead of real time`
          : "Demo clock: in step with real time"}
    </p>
  );
}
