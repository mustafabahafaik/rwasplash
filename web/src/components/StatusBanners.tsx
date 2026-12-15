"use client";

import type { Dashboard } from "@/lib/dashboard";

/** Vault-wide warnings: guardian pause (yellow) and exit-only mode (red). */
export default function StatusBanners({ data }: { data: Dashboard | null }) {
  if (!data) return null;
  return (
    <>
      {data.mode === "ExitOnly" && (
        <div role="alert" className="rounded-xl border border-danger-line bg-danger-soft px-4 py-3 text-sm text-danger">
          <span className="font-medium">Exit-only mode after a NAV drop.</span> Deposits are closed; withdrawals work.
        </div>
      )}
      {data.paused && (
        <div role="alert" className="rounded-xl border border-warn-line bg-warn-soft px-4 py-3 text-sm text-warn">
          <span className="font-medium">Deposits and instant withdrawals are paused.</span> Queue withdrawals still
          work.
        </div>
      )}
    </>
  );
}
