"use client";

// Lazy NAV keepalive: when a page sees an accepted NAV 12 h or older, it asks
// /api/keepalive once to refresh it, then reloads its data. At most one try
// per browser session (sessionStorage), shared by every component on the
// page, so a failing refresh can never loop.
import { useEffect, useSyncExternalStore } from "react";
import { KEEPALIVE_AFTER_SECS } from "@/lib/keepaliveShared";

const TRIED_KEY = "rwasplash.keepalive.tried";

let running: Promise<void> | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const isRunning = () => running !== null;

function alreadyTried(): boolean {
  try {
    return sessionStorage.getItem(TRIED_KEY) !== null;
  } catch {
    return true; // no storage: do not risk retrying on every render
  }
}

/** Starts the one refresh of this session, or joins the one already running. Null when it was used up. */
function start(): Promise<void> | null {
  if (running) return running;
  if (alreadyTried()) return null;
  try {
    sessionStorage.setItem(TRIED_KEY, String(Date.now()));
  } catch {
    // Storage blocked: the in-memory `running` still prevents a second call on this page.
  }
  running = fetch("/api/keepalive", { method: "POST" })
    .then(
      () => undefined,
      () => undefined,
    )
    .finally(() => {
      running = null;
      notify();
    });
  notify();
  return running;
}

/**
 * `asOf` and `now` are demo-clock unix seconds of the accepted NAV and of now.
 * Calls `reload` after the refresh; returns true while it is running.
 */
export function useNavKeepalive(asOf: number | undefined, now: number | undefined, reload: () => void): boolean {
  const old = asOf !== undefined && now !== undefined && now - asOf >= KEEPALIVE_AFTER_SECS;

  useEffect(() => {
    if (!old) return;
    const p = start();
    if (!p) return;
    let alive = true;
    p.then(() => {
      if (alive) reload();
    });
    return () => {
      alive = false;
    };
    // `reload` changes identity on every render; the trigger is the NAV age only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [old]);

  return useSyncExternalStore(subscribe, isRunning, () => false);
}

/** The small note shown while the refresh runs. */
export const REFRESHING_NAV = "Refreshing NAV…";
