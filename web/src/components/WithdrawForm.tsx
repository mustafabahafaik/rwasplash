"use client";

import { useState } from "react";
import { DECIMALS } from "@/lib/config";
import type { Dashboard } from "@/lib/dashboard";
import { CAP_HINT, friendlyError } from "@/lib/errors";
import { amount, fromUnits, parseUnits, unitsToInput, usd } from "@/lib/format";
import { previewWithdraw, sharesForAmount, withdrawInstant, withSlippage } from "@/lib/vaultTx";
import { usePreview } from "@/hooks/usePreview";
import TxStatus, { type Status } from "./TxStatus";
import type { SessionTx } from "./RecentTxs";
import { STEP_TEXT } from "./DepositForm";

type Props = {
  address: string;
  data: Dashboard | null;
  onDone: (tx: Omit<SessionTx, "id" | "at">) => void;
};

/** 10 bps, rounded up like the vault: used only until the on-chain preview arrives. */
const estimateNet = (gross: bigint) => gross - (gross * BigInt(10) + BigInt(9_999)) / BigInt(10_000);

export default function WithdrawForm({ address, data, onDone }: Props) {
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const busy = status.kind === "pending";

  const dollars = parseUnits(input, DECIMALS);
  const owned = data?.raw.sharesValue ?? BigInt(0);
  const inBalance = dollars !== null && dollars > BigInt(0) && dollars <= owned;
  const shares = data && inBalance ? sharesForAmount(dollars, data.raw.shares, data.raw.sharesValue) : null;
  const preview = usePreview(shares, previewWithdraw, data?.updatedAt.getTime() ?? 0);

  // What the vault counts against today's caps is the USDC paid out (after fee).
  const net = preview.value?.usdc ?? (dollars !== null ? estimateNet(dollars) : null);
  const left = data?.raw.userRemainingToday ?? BigInt(0);
  const overLimit = !!data && net !== null && net > left;

  let problem: string | null = null;
  if (data?.paused) problem = "Instant withdrawals are paused by the guardian. Use the Queue tab.";
  else if (data && !data.navFresh) problem = "NAV is stale. Instant withdrawals are paused until the price is updated.";
  else if (input.trim() !== "" && dollars === null) problem = "Enter a valid amount (up to 7 decimals).";
  else if (dollars !== null && dollars > owned) problem = "Exceeds your savings balance.";
  else if (overLimit)
    problem = `Exceeds today's instant limit: ${usd(fromUnits(left, DECIMALS))} left for you today. ${CAP_HINT}`;
  else if (shares === BigInt(0) && dollars !== null && dollars > BigInt(0)) problem = "This amount is too small to process.";
  else if (preview.error) problem = preview.error;

  const canSubmit =
    !!data && !busy && !problem && shares !== null && shares > BigInt(0) && preview.value !== undefined && preview.value.usdc > BigInt(0);

  const submit = async () => {
    if (!canSubmit || shares === null || !preview.value || dollars === null) return;
    const minOut = withSlippage(preview.value.usdc);
    try {
      const { hash, result } = await withdrawInstant(address, shares, minOut, (s) =>
        setStatus({ kind: "pending", text: STEP_TEXT[s] }),
      );
      const got = usd(fromUnits(result, DECIMALS));
      setStatus({ kind: "success", text: `Withdrew ${usd(fromUnits(dollars, DECIMALS))}: ${got} USDC sent to your wallet.`, hash });
      setInput("");
      onDone({ kind: "Instant withdrawal", amount: `${got} USDC`, hash });
    } catch (e) {
      setStatus({ kind: "error", text: friendlyError(e) });
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <p className="text-sm text-neutral-400">Paid now from the USDC buffer.</p>
        {data && (
          <button
            type="button"
            className="text-xs text-neutral-400 underline hover:text-neutral-200"
            onClick={() => setInput(unitsToInput(data.raw.sharesValue, DECIMALS))}
            disabled={busy}
          >
            Max {usd(data.sharesValue)}
          </button>
        )}
      </div>

      <label className="flex items-center gap-2 rounded-lg border border-neutral-700 px-3 py-2 focus-within:border-neutral-400">
        <span className="text-lg text-neutral-500">$</span>
        <input
          inputMode="decimal"
          placeholder="0.00"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={busy}
          className="w-full bg-transparent font-mono text-lg outline-none"
          aria-label="Dollar amount to withdraw"
        />
      </label>

      <div className="flex flex-col gap-1 text-sm text-neutral-400">
        <p className="flex justify-between">
          <span>Fee (0.1%)</span>
          <span className="font-mono">{preview.value ? usd(fromUnits(preview.value.fee, DECIMALS)) : "-"}</span>
        </p>
        <p className="flex justify-between">
          <span>You receive</span>
          <span className="font-mono text-neutral-200">
            {preview.value ? `${amount(fromUnits(preview.value.usdc, DECIMALS))} USDC` : preview.loading ? "…" : "-"}
          </span>
        </p>
      </div>
      {problem && <p className="text-sm text-amber-400">{problem}</p>}

      <button
        onClick={submit}
        disabled={!canSubmit}
        className="rounded-lg bg-primary shadow-soft px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-hi disabled:cursor-not-allowed disabled:opacity-40"
      >
        {busy ? "Withdrawing…" : "Withdraw now"}
      </button>
      {data && (
        <p className="text-xs text-neutral-600">
          Left today: {usd(data.userRemainingToday)} for you, {usd(data.vaultRemainingToday)} for the whole vault. Max
          slippage 0.5%.
        </p>
      )}
      <TxStatus status={status} />
    </div>
  );
}
