"use client";

import type { Dashboard } from "@/lib/dashboard";
import { ago, secs } from "@/lib/demoClock";
import { amount, usd } from "@/lib/format";

type Props = { data: Dashboard | null; error: string | null };

function Card({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="card rounded-xl border border-neutral-800 p-5">
      <p className="text-sm text-neutral-500">{label}</p>
      <div className="mt-2">{children}</div>
    </div>
  );
}

export default function BalancePanel({ data: d, error }: Props) {
  if (!d && error) return <p className="text-sm text-red-400">Could not read balances: {error}</p>;
  if (!d) return <BalanceSkeleton />;

  return (
    <section className="flex flex-col gap-3">
      <div className="grid gap-4 sm:grid-cols-2">
        <Card label="USDC in your wallet">
          <p className="font-mono text-2xl">{usd(d.usdc)}</p>
          {!d.accountExists && (
            <p className="mt-1 text-xs text-neutral-500">Account not on testnet yet. Use “Get test USDC”.</p>
          )}
          {d.accountExists && !d.hasTrustline && (
            <p className="mt-1 text-xs text-neutral-500">No USDC trustline yet. “Get test USDC” adds it.</p>
          )}
        </Card>

        <Card label="Your savings (spUSD)">
          <p className="font-mono text-2xl">{usd(d.sharesValue)}</p>
          <p className="mt-1 text-xs text-neutral-500">{amount(d.shares)} spUSD</p>
        </Card>

        <Card label="USTRY NAV (accepted by the vault)">
          <p className="font-mono text-2xl">${d.nav.toFixed(4)}</p>
          <p className="mt-1 text-xs text-neutral-500">
            updated {ago(secs(d.navAsOf), secs(d.now))} (demo clock)
            {!d.navFresh && <span className="ml-2 text-amber-400">stale: deposits and instant exits paused</span>}
          </p>
        </Card>

        <Card label="Vault mode">
          <p className={`text-2xl font-medium ${d.mode === "Normal" ? "text-emerald-400" : "text-amber-400"}`}>
            {d.mode === "Normal" ? "Normal" : "ExitOnly"}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            {d.mode === "Normal"
              ? "Deposits and withdrawals are open."
              : "NAV dropped: deposits are blocked, withdrawals stay open."}
          </p>
        </Card>

        <Card label="Instant withdrawals left today">
          <div className="flex flex-col gap-1">
            <p className="flex items-baseline justify-between gap-4">
              <span className="text-sm text-neutral-400">You</span>
              <span className="font-mono text-xl">{usd(d.userRemainingToday)}</span>
            </p>
            <p className="flex items-baseline justify-between gap-4">
              <span className="text-sm text-neutral-400">Whole vault</span>
              <span className="font-mono text-xl">{usd(d.vaultRemainingToday)}</span>
            </p>
          </div>
          <p className="mt-1 text-xs text-neutral-500">
            Per-person cap {usd(d.userCap)} a day, paid from the vault&apos;s USDC buffer.
          </p>
        </Card>
      </div>
      <p className="text-xs text-neutral-600">
        Updated {d.updatedAt.toLocaleTimeString("en-US")} · refreshes every 15 s
        {error && <span className="ml-2 text-red-400">last refresh failed: {error}</span>}
      </p>
    </section>
  );
}

/** While the first read is on its way: the same cards, the same heights, so nothing moves when it lands. */
function BalanceSkeleton() {
  const wait = <p className="font-mono text-2xl text-neutral-600">…</p>;
  const sub = <p className="mt-1 text-xs text-neutral-500">&nbsp;</p>;
  return (
    <section className="flex flex-col gap-3" aria-busy="true">
      <div className="grid gap-4 sm:grid-cols-2">
        <Card label="USDC in your wallet">{wait}</Card>
        <Card label="Your savings (spUSD)">
          {wait}
          {sub}
        </Card>
        <Card label="USTRY NAV (accepted by the vault)">
          {wait}
          {sub}
        </Card>
        <Card label="Vault mode">
          <p className="text-2xl font-medium text-neutral-600">…</p>
          {sub}
        </Card>
        <Card label="Instant withdrawals left today">
          <div className="flex flex-col gap-1">
            <p className="flex items-baseline justify-between gap-4">
              <span className="text-sm text-neutral-400">You</span>
              <span className="font-mono text-xl text-neutral-600">…</span>
            </p>
            <p className="flex items-baseline justify-between gap-4">
              <span className="text-sm text-neutral-400">Whole vault</span>
              <span className="font-mono text-xl text-neutral-600">…</span>
            </p>
          </div>
          {sub}
        </Card>
      </div>
      <p className="text-xs text-neutral-600" role="status">
        Reading balances from testnet…
      </p>
    </section>
  );
}
