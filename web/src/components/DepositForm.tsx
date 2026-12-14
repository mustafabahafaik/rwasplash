"use client";

import { useState } from "react";
import { DECIMALS, SCALE, SHARE_DECIMALS } from "@/lib/config";
import type { Dashboard } from "@/lib/dashboard";
import { friendlyError } from "@/lib/errors";
import { amount, fromUnits, parseUnits, unitsToInput, usd } from "@/lib/format";
import { deposit, previewDeposit, withSlippage, type TxStep } from "@/lib/vaultTx";
import { usePreview } from "@/hooks/usePreview";
import TxStatus, { type Status } from "./TxStatus";
import type { SessionTx } from "./RecentTxs";
import { usingPasskey, walletName } from "@/lib/wallet";

const MIN_DEPOSIT = BigInt(SCALE); // 1 USDC, as in the vault config

export const STEP_TEXT: Record<TxStep, string> = {
  build: "Preparing the transaction…",
  // A getter: the name of the wallet connected right now.
  get sign() {
    return usingPasskey()
      ? "Confirm with your passkey (no fee: the relayer pays)…"
      : `Confirm the transaction in ${walletName()}…`;
  },
  submit: "Submitted. Waiting for confirmation…",
};

type Props = {
  address: string;
  data: Dashboard | null;
  onDone: (tx: Omit<SessionTx, "id" | "at">) => void;
};

export default function DepositForm({ address, data, onDone }: Props) {
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const busy = status.kind === "pending";

  const usdc = parseUnits(input, DECIMALS);
  const inRange = usdc !== null && usdc >= MIN_DEPOSIT && (!data || usdc <= data.raw.usdc);
  const preview = usePreview(inRange ? usdc : null, previewDeposit, data?.updatedAt.getTime() ?? 0);

  // First problem wins; vault-wide blockers come before input problems.
  let problem: string | null = null;
  if (data?.paused) problem = "Deposits are paused by the guardian.";
  else if (data && data.mode !== "Normal") problem = "Deposits are paused: the vault is in exit-only mode.";
  else if (data && !data.navFresh) problem = "NAV is stale. Deposits are paused until the price is updated.";
  else if (input.trim() !== "" && usdc === null) problem = "Enter a valid amount (up to 7 decimals).";
  else if (usdc !== null && usdc < MIN_DEPOSIT) problem = "The minimum deposit is 1 USDC.";
  else if (usdc !== null && data && usdc > data.raw.usdc) problem = "Exceeds your USDC balance.";
  else if (preview.error) problem = preview.error;

  const canSubmit = !!data && !busy && !problem && inRange && preview.value !== undefined && preview.value > BigInt(0);

  const submit = async () => {
    if (!canSubmit || usdc === null || preview.value === undefined) return;
    const minShares = withSlippage(preview.value);
    try {
      const { hash, result } = await deposit(address, usdc, minShares, (s) =>
        setStatus({ kind: "pending", text: STEP_TEXT[s] }),
      );
      const text = `Deposited ${usd(fromUnits(usdc, DECIMALS))}, received ${amount(fromUnits(result, SHARE_DECIMALS))} spUSD.`;
      setStatus({ kind: "success", text, hash });
      setInput("");
      onDone({ kind: "Deposit", amount: `${usd(fromUnits(usdc, DECIMALS))} USDC`, hash });
    } catch (e) {
      setStatus({ kind: "error", text: friendlyError(e) });
    }
  };

  return (
    <section className="flex flex-col gap-3 card rounded-xl border border-neutral-800 p-5">
      <div className="flex items-baseline justify-between">
        <h2 className="font-medium">Deposit</h2>
        {data && (
          <button
            type="button"
            className="text-xs text-neutral-400 underline hover:text-neutral-200"
            onClick={() => setInput(unitsToInput(data.raw.usdc, DECIMALS))}
            disabled={busy}
          >
            Max {usd(data.usdc)}
          </button>
        )}
      </div>

      <label className="flex items-center gap-2 rounded-lg border border-neutral-700 px-3 py-2 focus-within:border-neutral-400">
        <input
          inputMode="decimal"
          placeholder="0.00"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={busy}
          className="w-full bg-transparent font-mono text-lg outline-none"
          aria-label="USDC amount to deposit"
        />
        <span className="text-sm text-neutral-500">USDC</span>
      </label>

      <p className="text-sm text-neutral-400">
        You get:{" "}
        <span className="font-mono text-neutral-200">
          {preview.value !== undefined
            ? `~${amount(fromUnits(preview.value, SHARE_DECIMALS))} spUSD`
            : preview.loading
              ? "…"
              : "-"}
        </span>
      </p>
      {problem && <p className="text-sm text-amber-400">{problem}</p>}

      <button
        onClick={submit}
        disabled={!canSubmit}
        className="rounded-lg bg-primary shadow-soft px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-hi disabled:cursor-not-allowed disabled:opacity-40"
      >
        {busy ? "Depositing…" : "Deposit"}
      </button>
      <p className="text-xs text-neutral-600">Minimum 1 USDC. Max slippage 0.5%.</p>
      <TxStatus status={status} />
    </section>
  );
}
