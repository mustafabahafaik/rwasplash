"use client";

import { useState } from "react";
import { DECIMALS } from "@/lib/config";
import type { Dashboard, QueueRequest } from "@/lib/dashboard";
import type { RequestStatusTag } from "@/lib/contracts";
import { friendlyError } from "@/lib/errors";
import { fromUnits, parseUnits, spusd, unitsToInput, usd } from "@/lib/format";
import { claimRequest, previewValue, processQueue, requestWithdraw, sharesForAmount } from "@/lib/vaultTx";
import { usePreview } from "@/hooks/usePreview";
import TxStatus, { type Status } from "./TxStatus";
import type { SessionTx } from "./RecentTxs";
import { STEP_TEXT } from "./DepositForm";

type Props = {
  address: string;
  data: Dashboard | null;
  onDone: (tx: Omit<SessionTx, "id" | "at">) => void;
};

/** Requests settled per "Process queue" call. */
const PROCESS_BATCH = 10;

const dollars = (v: bigint) => usd(fromUnits(v, DECIMALS));

const STATUS_STYLE: Record<RequestStatusTag, string> = {
  Pending: "border-neutral-700 text-neutral-300",
  Settled: "border-emerald-800 text-emerald-300",
  Claimed: "border-neutral-800 text-neutral-500",
};

export default function QueueForm({ address, data, onDone }: Props) {
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  // The vault forgets a request once it is claimed: keep this session's claims to show them as Claimed.
  const [claimed, setClaimed] = useState<QueueRequest[]>([]);
  const busy = status.kind === "pending";

  const amountIn = parseUnits(input, DECIMALS);
  const owned = data?.raw.sharesValue ?? BigInt(0);
  const inBalance = amountIn !== null && amountIn > BigInt(0) && amountIn <= owned;
  const shares = data && inBalance ? sharesForAmount(amountIn, data.raw.shares, data.raw.sharesValue) : null;
  const preview = usePreview(shares, previewValue, data?.updatedAt.getTime() ?? 0);

  const minRequest = data?.queue.minRequest ?? BigInt(0);
  const openCount = data?.requests.length ?? 0;
  const tooMany = !!data && openCount >= data.queue.maxOpen;

  let problem: string | null = null;
  if (tooMany) problem = `You have ${openCount} open requests (the maximum). Claim one before making another.`;
  else if (input.trim() !== "" && amountIn === null) problem = "Enter a valid amount (up to 7 decimals).";
  else if (amountIn !== null && amountIn > owned) problem = "Exceeds your savings balance.";
  else if (amountIn !== null && amountIn > BigInt(0) && amountIn < minRequest)
    problem = `The minimum queued withdrawal is ${dollars(minRequest)}.`;
  else if (preview.value !== undefined && preview.value < minRequest)
    problem = `The minimum queued withdrawal is ${dollars(minRequest)}.`;
  else if (preview.error) problem = preview.error;

  const canSubmit = !!data && !busy && !problem && shares !== null && shares > BigInt(0) && preview.value !== undefined;

  const submit = async () => {
    if (!canSubmit || shares === null || preview.value === undefined) return;
    const value = preview.value;
    try {
      const { hash, result } = await requestWithdraw(address, shares, (s) =>
        setStatus({ kind: "pending", text: STEP_TEXT[s] }),
      );
      setStatus({
        kind: "success",
        text: `Request #${result} queued: ${spusd(shares)} worth up to ${dollars(value)}. Process the queue, then claim.`,
        hash,
      });
      setInput("");
      onDone({ kind: "Queue request", amount: `#${result}, up to ${dollars(value)}`, hash });
    } catch (e) {
      setStatus({ kind: "error", text: friendlyError(e) });
    }
  };

  const pendingInVault = data?.queue.pendingCount ?? 0;
  const processProblem = !data
    ? null
    : !data.navFresh
      ? "NAV is stale: the queue can be processed after the price is updated."
      : null;

  const process = async () => {
    if (!data || busy || pendingInVault === 0 || processProblem) return;
    try {
      const { hash, result } = await processQueue(address, PROCESS_BATCH, (s) =>
        setStatus({ kind: "pending", text: STEP_TEXT[s] }),
      );
      const n = Number(result);
      setStatus(
        n > 0
          ? { kind: "success", text: `Settled ${n} request${n === 1 ? "" : "s"}. Settled requests can now be claimed.`, hash }
          : {
              kind: "error",
              text: "Nothing could be settled right now: the vault could not raise the USDC yet. Try again later.",
            },
      );
      onDone({ kind: "Process queue", amount: `${n} settled`, hash });
    } catch (e) {
      setStatus({ kind: "error", text: friendlyError(e) });
    }
  };

  const claim = async (r: QueueRequest) => {
    if (busy) return;
    try {
      const { hash, result } = await claimRequest(address, r.id, (s) =>
        setStatus({ kind: "pending", text: STEP_TEXT[s] }),
      );
      setStatus({ kind: "success", text: `Claimed request #${r.id}: ${dollars(result)} USDC sent to your wallet.`, hash });
      setClaimed((prev) => [{ ...r, status: "Claimed", payout: result }, ...prev.filter((x) => x.id !== r.id)]);
      onDone({ kind: "Queue claim", amount: `${dollars(result)} USDC`, hash });
    } catch (e) {
      setStatus({ kind: "error", text: friendlyError(e) });
    }
  };

  const openIds = new Set((data?.requests ?? []).map((r) => r.id.toString()));
  const rows = [...(data?.requests ?? []), ...claimed.filter((c) => !openIds.has(c.id.toString()))];

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between">
        <p className="text-sm text-neutral-400">Any size, settled in batches.</p>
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
          aria-label="Dollar amount to withdraw through the queue"
        />
      </label>

      <div className="flex flex-col gap-1 text-sm text-neutral-400">
        <p className="flex justify-between">
          <span>Shares to queue</span>
          <span className="font-mono">{shares !== null && shares > BigInt(0) ? spusd(shares) : "-"}</span>
        </p>
        <p className="flex justify-between">
          <span>Value now (payout cap)</span>
          <span className="font-mono text-neutral-200">
            {preview.value !== undefined ? dollars(preview.value) : preview.loading ? "…" : "-"}
          </span>
        </p>
      </div>
      {problem && <p className="text-sm text-amber-400">{problem}</p>}

      <button
        onClick={submit}
        disabled={!canSubmit}
        className="rounded-lg bg-neutral-100 px-4 py-2 text-sm font-medium text-neutral-900 hover:bg-white disabled:cursor-not-allowed disabled:opacity-40"
      >
        {busy ? "Working…" : "Request withdrawal"}
      </button>
      <p className="text-xs text-neutral-500">
        Larger withdrawals settle in batches. You receive the lower of the request-time and settlement-time value.
        Pausing never blocks the queue.
      </p>

      <div className="mt-2 flex flex-col gap-2 border-t border-neutral-800 pt-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-medium">My requests</h3>
          <button
            type="button"
            onClick={process}
            disabled={!data || busy || pendingInVault === 0 || !!processProblem}
            title="Anyone can process the queue. You sign and pay the network fee."
            className="rounded-lg border border-neutral-700 px-3 py-1 text-xs hover:bg-neutral-900 disabled:cursor-not-allowed disabled:opacity-40"
          >
            Process queue{pendingInVault > 0 ? ` (${pendingInVault} pending)` : ""}
          </button>
        </div>
        {processProblem && pendingInVault > 0 && <p className="text-xs text-amber-400">{processProblem}</p>}

        {rows.length === 0 ? (
          <p className="text-sm text-neutral-600">No open requests.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-neutral-900 rounded-lg border border-neutral-800 text-sm">
            {rows.map((r) => (
              <li key={r.id.toString()} className="flex items-center gap-3 px-3 py-2">
                <span className="w-8 font-mono text-neutral-500">#{r.id.toString()}</span>
                <span className="flex-1 font-mono">
                  {r.status === "Pending" ? `up to ${dollars(r.valueAtRequest)}` : dollars(r.payout)}
                </span>
                <span className={`rounded border px-1.5 py-0.5 text-xs ${STATUS_STYLE[r.status]}`}>{r.status}</span>
                <span className="hidden text-xs text-neutral-500 sm:inline" title="Requested at (vault clock)">
                  {r.requestedAt.toLocaleDateString("en-US", { month: "short", day: "numeric" })}{" "}
                  {r.requestedAt.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}
                </span>
                {r.status === "Settled" && (
                  <button
                    type="button"
                    onClick={() => claim(r)}
                    disabled={busy}
                    className="rounded-md bg-neutral-100 px-2 py-0.5 text-xs font-medium text-neutral-900 hover:bg-white disabled:opacity-40"
                  >
                    Claim
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-neutral-600">Times use the vault clock (it jumps with the demo&apos;s +days buttons).</p>
      </div>

      <TxStatus status={status} />
    </div>
  );
}
