"use client";

import type { Dashboard } from "@/lib/dashboard";
import { ago, secs } from "@/lib/demoClock";
import { NAV_HELP, SPUSD_HELP } from "@/lib/copy";
import { amount, modeLabel, usd } from "@/lib/format";

type Props = { data: Dashboard | null; error: string | null };

/** `help`: a fixed one-line explanation under the value (also in the skeleton, so nothing jumps). */
function Card({ label, help, children }: { label: string; help?: string; children: React.ReactNode }) {
  return (
    <div className="card min-w-0 rounded-xl border border-neutral-800 p-6">
      <p className="text-sm text-neutral-500">{label}</p>
      <div className="mt-2 min-h-[4.25rem]">{children}</div>
      {help && <p className="mt-2 text-xs text-neutral-500">{help}</p>}
    </div>
  );
}

// four across from 1280px (a little smaller there, the main column is narrowest), two by two below
const GRID = "grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 xl:grid-cols-4";
const BIG = "font-mono text-2xl xl:text-xl min-[1440px]:text-2xl";

/** The instant-exit allowance, as a slim full-width strip under the four cards. */
function Allowance({ you, vault, note }: { you: React.ReactNode; vault: React.ReactNode; note: React.ReactNode }) {
  return (
    <div className="card flex flex-col gap-3 rounded-xl border border-neutral-800 p-6 sm:flex-row sm:items-center sm:gap-8">
      <p className="text-sm text-neutral-500 sm:w-48 sm:shrink-0">Instant withdrawals left today</p>
      <p className="flex items-baseline gap-3">
        <span className="text-sm text-neutral-400">You</span>
        <span className="font-mono text-xl">{you}</span>
      </p>
      <p className="flex items-baseline gap-3">
        <span className="whitespace-nowrap text-sm text-neutral-400">Whole vault</span>
        <span className="font-mono text-xl">{vault}</span>
      </p>
      <p className="text-xs text-neutral-500 sm:ml-auto sm:min-h-[2lh] sm:max-w-64 sm:text-right">{note}</p>
    </div>
  );
}

export default function BalancePanel({ data: d, error }: Props) {
  if (!d && error) return <p className="text-sm text-danger">Could not read balances: {error}</p>;
  if (!d) return <BalanceSkeleton />;

  return (
    <section className="flex flex-col gap-4" aria-label="Your balances">
      <div className={GRID}>
        <Card label="USDC in your wallet">
          <p className={BIG}>{usd(d.usdc)}</p>
          {!d.accountExists && (
            <p className="mt-1 text-xs text-neutral-500">Account not on testnet yet. Use “Get test USDC”.</p>
          )}
          {d.accountExists && !d.hasTrustline && (
            <p className="mt-1 text-xs text-neutral-500">No USDC trustline yet. “Get test USDC” adds it.</p>
          )}
        </Card>

        <Card label="Your savings (spUSD)" help={SPUSD_HELP}>
          <p className={BIG}>{usd(d.sharesValue)}</p>
          <p className="mt-1 text-xs text-neutral-500">{amount(d.shares)} spUSD</p>
          <p className="mt-1 text-xs text-neutral-500">
            Share price <span className="font-mono">${d.sharePrice.toFixed(4)}</span> · est. ~2.9%/yr, not guaranteed
          </p>
        </Card>

        <Card label="USTRY NAV" help={NAV_HELP}>
          <p className={BIG}>${d.nav.toFixed(4)}</p>
          <p className="mt-1 text-xs text-neutral-500">
            accepted by the vault · updated {ago(secs(d.navAsOf), secs(d.now))} (demo clock)
            {!d.navFresh && <span className="ml-2 text-warn">stale: deposits and instant exits paused</span>}
          </p>
        </Card>

        <Card label="Vault mode">
          <p className={`text-2xl font-medium xl:text-xl min-[1440px]:text-2xl ${d.mode === "Normal" ? "text-ok" : "text-warn"}`}>
            {modeLabel(d.mode)}
          </p>
          <p className="mt-1 text-xs text-neutral-500">
            {d.mode === "Normal"
              ? "Deposits and withdrawals are open."
              : "NAV dropped: deposits are blocked, withdrawals stay open."}
          </p>
        </Card>
      </div>
      <Allowance
        you={usd(d.userRemainingToday)}
        vault={usd(d.vaultRemainingToday)}
        note={<>Per-person cap {usd(d.userCap)} a day, paid from the vault&apos;s USDC buffer.</>}
      />
      <p className="text-xs text-neutral-600">
        Updated {d.updatedAt.toLocaleTimeString("en-US")} · refreshes every 15 s
        {error && <span className="ml-2 text-danger">last refresh failed: {error}</span>}
      </p>
    </section>
  );
}

/** While the first read is on its way: the same cards, the same heights, so nothing moves when it lands. */
function BalanceSkeleton() {
  const wait = <p className={`${BIG} text-neutral-600`}>…</p>;
  const sub = <p className="mt-1 text-xs text-neutral-500">&nbsp;</p>;
  return (
    <section className="flex flex-col gap-4" aria-busy="true" aria-label="Your balances">
      <div className={GRID}>
        <Card label="USDC in your wallet">{wait}</Card>
        <Card label="Your savings (spUSD)" help={SPUSD_HELP}>
          {wait}
          {sub}
        </Card>
        <Card label="USTRY NAV" help={NAV_HELP}>
          {wait}
          {sub}
        </Card>
        <Card label="Vault mode">
          {wait}
          {sub}
        </Card>
      </div>
      <Allowance you="…" vault="…" note={<>&nbsp;</>} />
      <p className="text-xs text-neutral-600" role="status">
        Reading balances from testnet…
      </p>
    </section>
  );
}
