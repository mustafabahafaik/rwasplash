"use client";

import type { Dashboard } from "@/lib/dashboard";

/** Vault-wide warnings: guardian pause (yellow) and exit-only mode (red). */
export default function StatusBanners({ data }: { data: Dashboard | null }) {
  if (!data) return null;
  return (
    <>
      {data.mode === "ExitOnly" && (
        <div role="alert" className="rounded-xl border border-red-800 bg-red-950/50 px-4 py-3 text-sm text-red-200">
          <span className="font-medium">Exit-only mode after a NAV drop.</span> Deposits are closed; withdrawals work.
        </div>
      )}
      {data.paused && (
        <div role="alert" className="rounded-xl border border-amber-700 bg-amber-950/50 px-4 py-3 text-sm text-amber-200">
          <span className="font-medium">Deposits and instant withdrawals are paused.</span> Queue withdrawals still
          work.
        </div>
      )}
    </>
  );
}
