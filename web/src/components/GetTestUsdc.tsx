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

type Props = { address: string | null; onDone: (tx?: Omit<SessionTx, "id" | "at">) => void };

export default function GetTestUsdc({ address, onDone }: Props) {
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const busy = status.kind === "busy";

  const run = async () => {
    if (!address) return;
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

  // A featured card at the top of the side column: the first thing a new visitor needs.
  return (
    <section className="card flex flex-col gap-3 rounded-xl border border-pink p-6" aria-labelledby="test-usdc-heading">
      <h2 id="test-usdc-heading" className="font-medium">
        Get test USDC
      </h2>
      <p className="min-h-[2lh] text-sm text-neutral-400" aria-live="polite">
        {!address && status.kind === "idle" && "Connect a wallet or passkey first, then mint 1,000 testnet USDC. No real funds."}
        {address && status.kind === "idle" && "1,000 testnet USDC, once a day. No real funds."}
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
      <button
        onClick={run}
        disabled={busy || !address}
        className="self-start rounded-[2px] bg-primary px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-hi disabled:cursor-not-allowed disabled:opacity-40"
      >
        {busy ? "Working…" : "Get test USDC"}
      </button>
    </section>
  );
}
