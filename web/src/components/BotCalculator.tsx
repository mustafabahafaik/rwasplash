"use client";

import { useState } from "react";
import { usd } from "@/lib/format";

/** Fixed sign-up bonus per account, the model RWASplash does NOT use. */
const BONUS = 5;
/** Instant exit fee: a bot that deposits and leaves pays it once. */
const EXIT_FEE = 0.001;

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const times = (v: number) => (Number.isFinite(v) ? `${v.toFixed(1)}x` : "∞");

function NumberInput({
  label,
  value,
  onChange,
  prefix,
  hint,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  prefix?: string;
  hint?: string;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-neutral-400">{label}</span>
      <span className="flex items-center gap-1 rounded-lg border border-neutral-700 px-3 py-1.5 focus-within:border-neutral-400">
        {prefix && <span className="text-neutral-500">{prefix}</span>}
        <input
          type="number"
          min={0}
          step="any"
          value={Number.isFinite(value) ? value : 0}
          onChange={(e) => onChange(Math.max(0, Number(e.target.value) || 0))}
          className="w-full bg-transparent font-mono outline-none"
        />
      </span>
      {hint && <span className="text-xs text-neutral-600">{hint}</span>}
    </label>
  );
}

function Line({ k, v, strong = false }: { k: string; v: string; strong?: boolean }) {
  return (
    <p className="flex justify-between gap-4">
      <span className="text-neutral-400">{k}</span>
      <span className={`font-mono ${strong ? "text-lg text-neutral-100" : ""}`}>{v}</span>
    </p>
  );
}

export default function BotCalculator() {
  const [bots, setBots] = useState(1_000);
  const [deposit, setDeposit] = useState(50);
  const [budget, setBudget] = useState(8_000);
  const [setup, setSetup] = useState(0.2);
  const [others, setOthers] = useState(1_000_000);

  // Cost of one bot account: setup (fees, account) + one instant exit fee.
  const cost = setup + deposit * EXIT_FEE;
  const botCapital = bots * deposit;

  // (a) Fixed $5 per account, first come first served until the budget runs out.
  const aTake = Math.min(bots * BONUS, budget);
  const aShare = budget > 0 ? aTake / budget : 0;
  const aPerBot = bots > 0 ? aTake / bots : 0;
  const aRoi = cost > 0 ? (aPerBot - cost) / cost : Infinity;

  // (b) Balance x time: everyone holds for the whole campaign, so the reward
  // is proportional to capital. The account count does not appear at all.
  const total = botCapital + others;
  const bShare = total > 0 ? botCapital / total : 0;
  const bTake = bShare * budget;
  const bRatePerDollar = total > 0 ? budget / total : 0;
  const splitCost = bots * cost;
  const oneAccountCost = cost;

  return (
    <section className="flex flex-col gap-4">
      <div>
        <h2 className="text-2xl font-semibold">Why balance × time, not trading volume</h2>
        <p className="mt-1 text-sm text-neutral-400">
          A per-account bonus pays bots to open many small accounts. Rewards that follow balance × time pay every
          dollar the same, so splitting a balance over many accounts earns nothing extra and only adds costs.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <NumberInput label="Bot accounts" value={bots} onChange={setBots} />
        <NumberInput label="Deposit per account" prefix="$" value={deposit} onChange={setDeposit} />
        <NumberInput label="Campaign budget" prefix="$" value={budget} onChange={setBudget} />
      </div>
      <details className="text-sm text-neutral-400">
        <summary className="cursor-pointer text-xs text-neutral-500">Assumptions</summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          <NumberInput
            label="Setup cost per bot account (assumed)"
            prefix="$"
            value={setup}
            onChange={setSetup}
            hint={`Plus the 0.1% exit fee: ${usd(deposit * EXIT_FEE)} at ${usd(deposit)}. Total ${usd(cost)} per account.`}
          />
          <NumberInput
            label="Other savers' deposits (assumed)"
            prefix="$"
            value={others}
            onChange={setOthers}
            hint="Only used in (b): everyone holds for the whole campaign."
          />
        </div>
      </details>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-2 rounded-xl border border-red-900 bg-red-950/20 p-4 text-sm">
          <h3 className="font-medium text-red-200">(a) Fixed {usd(BONUS)} bonus per account</h3>
          <Line k="Bots take" v={usd(aTake)} />
          <Line k="Share of the budget" v={pct(aShare)} strong />
          <Line k="Bonus per bot account" v={usd(aPerBot)} />
          <Line k="Cost per bot account" v={usd(cost)} />
          <Line k="Bot return on cost" v={times(aRoi)} strong />
          <p className="text-xs text-red-300/80">
            Every extra account is another {usd(BONUS)}: the more accounts, the more the bots take.
          </p>
        </div>

        <div className="flex flex-col gap-2 rounded-xl border border-emerald-900 bg-emerald-950/20 p-4 text-sm">
          <h3 className="font-medium text-emerald-200">(b) Balance × time (RWASplash)</h3>
          <Line k="Bots take" v={usd(bTake)} />
          <Line k="Share of the budget" v={pct(bShare)} strong />
          <Line k="Reward per $1 held" v={`$${bRatePerDollar.toFixed(4)}`} />
          <Line k={`Same ${usd(botCapital)} in 1 account`} v={`${usd(bTake)} - ${usd(oneAccountCost)} cost`} />
          <Line k={`Split over ${bots.toLocaleString("en-US")} accounts`} v={`${usd(bTake)} - ${usd(splitCost)} cost`} />
          <p className="text-xs text-emerald-300/80">
            The share depends only on capital, never on the account count. Splitting earns the same and costs{" "}
            {usd(Math.max(0, splitCost - oneAccountCost))} more.
          </p>
        </div>
      </div>
    </section>
  );
}
