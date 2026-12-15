"use client";

import { useState } from "react";
import type { Dashboard } from "@/lib/dashboard";
import { ago, secs, until } from "@/lib/demoClock";
import { friendlyError } from "@/lib/errors";
import { fromUnits, spusd, usd } from "@/lib/format";
import { SHARE_DECIMALS } from "@/lib/config";
import { claimRewards, releaseRewards } from "@/lib/vaultTx";
import TxStatus, { type Status } from "./TxStatus";
import type { SessionTx } from "./RecentTxs";
import { STEP_TEXT } from "./DepositForm";

type Props = {
  address: string;
  data: Dashboard | null;
  onDone: (tx: Omit<SessionTx, "id" | "at">) => void;
};

const ZERO = BigInt(0);

/** Reward amounts are spUSD shares: show dollars first, shares second. */
function Amount({ shares, price, big = false }: { shares: bigint; price: number; big?: boolean }) {
  return (
    <span className="flex flex-col items-end">
      <span className={`font-mono ${big ? "text-xl" : ""}`}>{usd(fromUnits(shares, SHARE_DECIMALS) * price)}</span>
      <span className="font-mono text-xs text-neutral-500">{spusd(shares)}</span>
    </span>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 text-sm">
      <span className="text-neutral-400">{label}</span>
      {children}
    </div>
  );
}

export default function RewardsCard({ address, data, onDone }: Props) {
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const busy = status.kind === "pending";

  // first read still on its way: hold the card's place (same title, about the same height) so nothing jumps
  if (!data)
    return (
      <section className="flex flex-col gap-4 card rounded-xl border border-neutral-800 p-6 sm:min-h-[20.5rem]" aria-busy="true">
        <h2 className="font-medium">Savings campaign</h2>
        <p className="text-sm text-neutral-500">Reading the campaign…</p>
      </section>
    );
  const c = data.campaign;
  const r = data.rewards;
  const price = data.sharePrice;
  const now = secs(data.now);
  const toUsd = (s: bigint) => usd(fromUnits(s, SHARE_DECIMALS) * price);

  const campaignState = !c.exists
    ? { text: "No campaign yet", tone: "text-neutral-400" }
    : c.active
      ? { text: "Active", tone: "text-emerald-400" }
      : c.closed
        ? { text: "Closed", tone: "text-neutral-400" }
        : { text: "Ended, waiting to be closed", tone: "text-amber-400" };

  const claim = async () => {
    if (busy || r.accrued <= ZERO) return;
    try {
      const { hash, result } = await claimRewards(address, (s) => setStatus({ kind: "pending", text: STEP_TEXT[s] }));
      setStatus({
        kind: "success",
        text: `${toUsd(result)} (${spusd(result)}) moved into your 90-day vesting schedule.`,
        hash,
      });
      onDone({ kind: "Rewards to vesting", amount: `${toUsd(result)} (${spusd(result)})`, hash });
    } catch (e) {
      setStatus({ kind: "error", text: friendlyError(e) });
    }
  };

  const release = async () => {
    if (busy || r.vested <= ZERO) return;
    try {
      const { hash, result } = await releaseRewards(address, (s) => setStatus({ kind: "pending", text: STEP_TEXT[s] }));
      setStatus({
        kind: "success",
        text: `Released ${toUsd(result)} (${spusd(result)}) to your savings balance.`,
        hash,
      });
      onDone({ kind: "Rewards released", amount: `${toUsd(result)} (${spusd(result)})`, hash });
    } catch (e) {
      setStatus({ kind: "error", text: friendlyError(e) });
    }
  };

  const pct = Math.round(r.progress * 100);
  const hasSchedule = r.vesting > ZERO;

  return (
    <section className="flex flex-col gap-4 card rounded-xl border border-neutral-800 p-6">
      <div className="flex items-baseline justify-between gap-4">
        <h2 className="font-medium">Savings campaign</h2>
        <span className={`text-sm ${campaignState.tone}`}>{campaignState.text}</span>
      </div>

      <div className="grid gap-6 sm:grid-cols-2">
        {/* Campaign */}
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-medium uppercase tracking-wide text-neutral-500">Sponsor campaign</h3>
          {c.exists ? (
            <>
              <Row label="Total budget">
                <Amount shares={c.budget} price={price} />
              </Row>
              <Row label={c.active ? "Ends" : "Ended"}>
                <span className="text-right font-mono">
                  {c.active ? until(secs(c.end), now) : ago(secs(c.end), now)}
                  <span className="block text-xs text-neutral-500">demo clock</span>
                </span>
              </Row>
              <Row label="Streamed to savers">
                <Amount shares={c.distributed > c.budget ? c.budget : c.distributed} price={price} />
              </Row>
            </>
          ) : (
            <p className="text-sm text-neutral-500">
              A sponsor has not funded a campaign yet. Rewards follow balance × time, so holding longer earns more.
            </p>
          )}
        </div>

        {/* User */}
        <div className="flex flex-col gap-2">
          <h3 className="text-xs font-medium uppercase tracking-wide text-neutral-500">Your rewards</h3>
          <Row label="Earned, claimable">
            <Amount shares={r.accrued} price={price} big />
          </Row>

          <div className="flex flex-col gap-1">
            <div className="flex justify-between text-xs text-neutral-400">
              <span>Vesting</span>
              <span>
                {hasSchedule
                  ? `${pct}% unlocked${
                      r.vestEnd ? (secs(r.vestEnd) > now ? ` · fully vested ${until(secs(r.vestEnd), now)}` : " · fully vested") : ""
                    }`
                  : "nothing vesting"}
              </span>
            </div>
            <div
              className="h-2 overflow-hidden rounded-full bg-neutral-800"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={hasSchedule ? pct : 0}
              aria-label="Vesting progress"
            >
              <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${hasSchedule ? pct : 0}%` }} />
            </div>
            {hasSchedule && (
              <p className="text-xs text-neutral-500">
                Unlocked / total: {toUsd(r.vested)} / {toUsd(r.vesting)} ({spusd(r.vested)} / {spusd(r.vesting)})
              </p>
            )}
          </div>

          <Row label="Releasable now">
            <Amount shares={r.vested} price={price} />
          </Row>
          {r.released > ZERO && (
            <Row label="Released so far">
              <Amount shares={r.released} price={price} />
            </Row>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          onClick={claim}
          disabled={busy || r.accrued <= ZERO}
          className="rounded-[2px] bg-primary px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-hi disabled:cursor-not-allowed disabled:opacity-40"
        >
          Claim to vesting
        </button>
        <button
          onClick={release}
          disabled={busy || r.vested <= ZERO}
          className="rounded-lg border border-neutral-700 px-4 py-2 text-sm hover:bg-neutral-900 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Release vested
        </button>
      </div>
      <p className="text-xs text-neutral-500">
        Rewards vest over 90 days. Withdrawing principal forfeits the same share of unvested rewards.
      </p>
      <TxStatus status={status} />
    </section>
  );
}
