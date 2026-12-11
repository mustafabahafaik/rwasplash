"use client";

import { useState } from "react";
import { config } from "@/lib/config";
import { getTestUsdc } from "@/lib/faucet";
import { usd } from "@/lib/format";
import { friendlyError } from "@/lib/errors";
import type { SessionTx } from "./RecentTxs";

type Status =
  | { kind: "idle" }
  | { kind: "busy"; step: string }
  | { kind: "done"; text: string; hash?: string }
  | { kind: "error"; text: string };

type Props = { address: string; onDone: (tx?: Omit<SessionTx, "id" | "at">) => void };

export default function GetTestUsdc({ address, onDone }: Props) {
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const busy = status.kind === "busy";

  const run = async () => {
    setStatus({ kind: "busy", step: "Starting…" });
    try {
      const r = await getTestUsdc(address, (step) => setStatus({ kind: "busy", step }));
      if (r.kind === "minted") {
        setStatus({ kind: "done", text: `${usd(r.amount)} test USDC sent to your wallet.`, hash: r.hash });
        onDone({ kind: "Test USDC", amount: `${usd(r.amount)} USDC`, hash: r.hash });
        return;
      } else {
        setStatus({
          kind: "done",
          text: `You already got test USDC today. Next mint after ${r.nextAt.toLocaleString("en-US")}.`,
        });
      }
      onDone();
    } catch (e) {
      setStatus({ kind: "error", text: friendlyError(e) });
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-4">
      <button
        onClick={run}
        disabled={busy}
        className="rounded-lg border border-neutral-700 px-4 py-2 text-sm font-medium hover:bg-neutral-900 disabled:opacity-60"
      >
        {busy ? "Working…" : "Get test USDC"}
      </button>
      <p className="text-sm text-neutral-400" aria-live="polite">
        {status.kind === "idle" && "1,000 testnet USDC, once a day. No real funds."}
        {status.kind === "busy" && status.step}
        {status.kind === "done" && (
          <>
            {status.text}{" "}
            {status.hash && (
              <a
                className="underline hover:text-neutral-200"
                href={`${config.explorer}/tx/${status.hash}`}
                target="_blank"
                rel="noreferrer"
              >
                View transaction
              </a>
            )}
          </>
        )}
        {status.kind === "error" && <span className="text-red-400">{status.text}</span>}
      </p>
    </div>
  );
}
