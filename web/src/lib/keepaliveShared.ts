// Shared by the /api/keepalive route and the browser's lazy trigger.

/** Refresh the NAV once it is older than this (the vault calls it stale at 36 h). */
export const KEEPALIVE_AFTER_SECS = 12 * 60 * 60;

export type KeepaliveReply =
  | {
      refreshed: boolean;
      /** NAV age on the demo clock, hours, after the call. */
      navAgeHours: number;
      nav: number;
      /** true when a parallel call refreshed it first. */
      raced?: boolean;
      txs?: { label: string; hash?: string }[];
    }
  | { status: "rate_limited"; error: string; retryAfter: number }
  | { error: string };
