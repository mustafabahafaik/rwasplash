"use client";

import { useEffect, useState } from "react";
import { friendlyError } from "@/lib/errors";

/**
 * Debounced read-only preview for `arg` (re-run when `refreshKey` changes).
 * Returns nothing while `arg` is null or <= 0, or until the matching answer arrives.
 */
export function usePreview<T>(arg: bigint | null, fn: (a: bigint) => Promise<T>, refreshKey: number) {
  const [state, setState] = useState<{ arg: bigint; value?: T; error?: string } | null>(null);
  const active = arg !== null && arg > BigInt(0);

  useEffect(() => {
    if (arg === null || arg <= BigInt(0)) return;
    let alive = true;
    const t = setTimeout(async () => {
      try {
        const value = await fn(arg);
        if (alive) setState({ arg, value });
      } catch (e) {
        if (alive) setState({ arg, error: friendlyError(e) });
      }
    }, 300);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [arg, fn, refreshKey]);

  const match = active && state?.arg === arg ? state : null;
  return { value: match?.value, error: match?.error, loading: active && !match };
}
