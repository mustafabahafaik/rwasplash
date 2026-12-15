"use client";

import { useEffect, useState } from "react";
import { ATTACK_LABEL } from "@/lib/copy";
import { loadDashboard } from "@/lib/dashboard";
import type {
  AdvanceResult,
  AttackResult,
  CloseCampaignResult,
  DemoTx,
  FundCampaignResult,
  NavRejectReason,
  ResetResult,
} from "@/lib/demoTypes";
import { friendlyError } from "@/lib/errors";
import { usd } from "@/lib/format";
import { explorerTx } from "./TxStatus";

type Action = "+1" | "+7" | "+30" | "attack" | "reset" | "fund" | "close";

/** Dollar value of the connected account's shares around a demo action. */
type Savings = { before: number; after: number };

type Shown =
  | { kind: "advance"; r: AdvanceResult; savings?: Savings }
  | { kind: "attack"; r: AttackResult; savings?: Savings }
  | { kind: "reset"; r: ResetResult }
  | { kind: "fund"; r: FundCampaignResult }
  | { kind: "close"; r: CloseCampaignResult }
  | { kind: "error"; text: string };

const REASONS: Record<NavRejectReason, string> = {
  OutOfBand: "outside the allowed band ($0.90 - $1.50)",
  IncreaseTooFast: "increase too fast (max +0.05% per day since the last accepted NAV)",
  DropTooLarge: "drop larger than 5% (only the guardian can accept it)",
  FutureTimestamp: "timestamp in the future",
};

const nav = (v: number) => `$${v.toFixed(4)}`;

/** A message written by our demo route handlers: already safe to show. */
class DemoRequestError extends Error {}

async function post<T>(path: string, body?: object): Promise<T> {
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => null)) as (T & { error?: string; retryAfter?: number }) | null;
  if (res.status === 429) {
    const s = data?.retryAfter;
    throw new DemoRequestError(`Please wait a few seconds${s ? ` (about ${s} s)` : ""}: one demo action of each kind every 20 s.`);
  }
  if (!res.ok || !data) throw new DemoRequestError(data?.error ?? "The demo action failed. Try again in a few seconds.");
  return data;
}

function TxLinks({ txs }: { txs: DemoTx[] }) {
  return (
    <ul className="mt-1 flex flex-col gap-0.5 text-xs">
      {txs.map((t) => (
        <li key={t.label}>
          {t.hash ? (
            <a className="underline hover:no-underline" href={explorerTx(t.hash)} target="_blank" rel="noreferrer">
              {t.label}
            </a>
          ) : (
            <span>{t.label}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

function Restored({ r }: { r: ResetResult }) {
  const ok = r.sync.result === "Accepted";
  return (
    <div className={`rounded-lg border px-3 py-2 text-sm ${ok ? "border-ok-line bg-ok-soft text-ok" : "border-warn-line bg-warn-soft text-warn"}`}>
      {ok ? `NAV restored: the oracle publishes ${nav(r.nav)} again and the vault accepted it.` : `NAV reset sent, but the vault answered ${r.sync.result}.`}
      <TxLinks txs={r.txs} />
    </div>
  );
}

/** What a finished demo action reports to the "Try it in 60 seconds" guide. */
export type DemoDone = { kind: "advance"; days: number } | { kind: "attack" };

type Props = {
  /** Connected wallet, or null: every demo action is server-side, only the savings lines need it. */
  address: string | null;
  onChanged: () => void;
  onDone?: (r: DemoDone) => void;
};

export default function DemoPanel({ address, onChanged, onDone }: Props) {
  // null while asking the server: the panel is drawn (buttons off) so the column does not jump when it answers
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);

  // The panel exists only when the server has DEMO_MODE=true (else /api/demo is 404).
  useEffect(() => {
    let alive = true;
    fetch("/api/demo")
      .then((r) => alive && setEnabled(r.ok))
      .catch(() => alive && setEnabled(false));
    return () => {
      alive = false;
    };
  }, []);

  if (enabled === false) return null;

  const readSavings = async () =>
    address ? await loadDashboard(address).then((d) => d.sharesValue, () => null) : null;

  const run = async (action: Action) => {
    if (busy) return; // one demo request at a time (the server enforces it too)
    setBusy(action);
    setShown(null);
    try {
      if (action === "+1" || action === "+7" || action === "+30") {
        const before = await readSavings();
        const r = await post<AdvanceResult>("/api/demo/advance", { days: Number(action.slice(1)) });
        const after = await readSavings();
        setShown({ kind: "advance", r, savings: before !== null && after !== null ? { before, after } : undefined });
        onDone?.({ kind: "advance", days: r.days });
      } else if (action === "attack") {
        const before = await readSavings();
        const r = await post<AttackResult>("/api/demo/attack");
        const after = await readSavings();
        onDone?.({ kind: "attack" });
        setShown({ kind: "attack", r, savings: before !== null && after !== null ? { before, after } : undefined });
      } else if (action === "fund") {
        const r = await post<FundCampaignResult>("/api/demo/fund-campaign");
        setShown({ kind: "fund", r });
      } else if (action === "close") {
        const r = await post<CloseCampaignResult>("/api/demo/close-campaign");
        setShown({ kind: "close", r });
      } else {
        const r = await post<ResetResult>("/api/demo/reset");
        setShown({ kind: "reset", r });
      }
    } catch (e) {
      setShown({ kind: "error", text: e instanceof DemoRequestError ? e.message : friendlyError(e) });
    } finally {
      setBusy(null);
      onChanged(); // refresh balances right away
    }
  };

  const button = (action: Action, label: string, danger = false) => (
    <button
      onClick={() => run(action)}
      disabled={busy !== null || !enabled}
      className={`rounded-[2px] border px-3 py-1.5 text-sm disabled:cursor-not-allowed disabled:opacity-40 ${
        danger ? "border-danger-line text-danger hover:bg-danger-soft" : "border-neutral-700 hover:bg-neutral-900"
      }`}
    >
      {busy === action ? "Working…" : label}
    </button>
  );

  return (
    <section id="demo-controls" className="flex scroll-mt-6 flex-col gap-3 rounded-xl border border-dashed border-neutral-700 p-6">
      <div>
        <h2 className="font-medium">Demo controls</h2>
        <p className="text-xs text-neutral-500">
          Testnet demo only. Moves the mock issuer&apos;s clock and NAV, signed on the server.
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        {button("+1", "+1 day")}
        {button("+7", "+7 days")}
        {button("+30", "+30 days")}
        {button("attack", ATTACK_LABEL, true)}
        {button("reset", "Reset demo")}
      </div>
      <div className="flex flex-wrap gap-2">
        {button("fund", "Fund campaign (1,000 USDC, 30 days)")}
        {button("close", "Close campaign")}
      </div>
      {busy && (
        <p className="text-sm text-neutral-400" role="status">
          <span className="mr-1 inline-block animate-pulse">●</span>
          Sending testnet transactions… this takes 10-60 seconds.
        </p>
      )}

      {shown?.kind === "error" && (
        <div className="rounded-lg border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger" role="alert">{shown.text}</div>
      )}

      {shown?.kind === "advance" && (
        <div className="flex flex-col gap-2">
          {shown.r.resetFirst && (
            <p className="text-xs text-neutral-400">The oracle still published the attack NAV, so it was reset first.</p>
          )}
          <div
            className={`rounded-lg border px-3 py-2 text-sm ${
              shown.r.sync.result === "Accepted" ? "border-ok-line bg-ok-soft text-ok" : "border-warn-line bg-warn-soft text-warn"
            }`}
          >
            +{shown.r.days} {shown.r.days === 1 ? "day" : "days"}: NAV {nav(shown.r.before)} → {nav(shown.r.after)}{" "}
            {shown.r.sync.result === "Accepted"
              ? "(accepted by the vault)"
              : `(vault answered ${shown.r.sync.result}${shown.r.sync.reason ? `: ${REASONS[shown.r.sync.reason]}` : ""})`}
            {shown.savings && shown.savings.before > 0 && (
              <p className="mt-1 font-medium">
                Your savings {usd(shown.savings.before)} → {usd(shown.savings.after)} (
                {shown.savings.after >= shown.savings.before ? "+" : "-"}
                {usd(Math.abs(shown.savings.after - shown.savings.before))})
              </p>
            )}
            {shown.r.campaignRenewed && <p className="mt-1">A new sponsor campaign started.</p>}
            <TxLinks txs={shown.r.txs} />
          </div>
          {shown.r.campaignError && (
            <div className="rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-sm text-warn">{shown.r.campaignError}</div>
          )}
        </div>
      )}

      {shown?.kind === "attack" && (
        <div className="flex flex-col gap-2">
          {shown.r.sync.result === "Rejected" ? (
            <div className="rounded-lg border border-danger-line bg-danger-soft px-3 py-2 text-sm text-danger">
              <p className="font-medium">
                Vault rejected NAV {nav(shown.r.proposed)}, kept {nav(shown.r.after)}
              </p>
              <p className="mt-1 text-danger">
                Reason: {shown.r.sync.reason ? REASONS[shown.r.sync.reason] : "NavRejected"}.
              </p>
              <p className="mt-1 text-danger">
                Vault NAV before {nav(shown.r.before)}, after {nav(shown.r.after)}
                {shown.r.before === shown.r.after ? " (unchanged)" : ""}.
                {shown.savings && (
                  <>
                    {" "}
                    Your savings before {usd(shown.savings.before)}, after {usd(shown.savings.after)}
                    {Math.abs(shown.savings.before - shown.savings.after) < 0.005 ? " (unchanged)" : ""}.
                  </>
                )}
              </p>
              <TxLinks txs={shown.r.txs} />
            </div>
          ) : (
            <div className="rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-sm text-warn">
              The vault answered {shown.r.sync.result} to NAV {nav(shown.r.proposed)}; its NAV is {nav(shown.r.after)}.
              <TxLinks txs={shown.r.txs} />
            </div>
          )}
          {shown.r.restore && <Restored r={shown.r.restore} />}
          {shown.r.restoreError && (
            <div className="rounded-lg border border-warn-line bg-warn-soft px-3 py-2 text-sm text-warn">{shown.r.restoreError}</div>
          )}
        </div>
      )}

      {shown?.kind === "reset" && <Restored r={shown.r} />}

      {shown?.kind === "fund" && (
        <div className="rounded-lg border border-ok-line bg-ok-soft px-3 py-2 text-sm text-ok">
          Campaign funded: the sponsor deposited {usd(shown.r.usdc)}; budget {usd(shown.r.budgetUsd)}{" "}
          streams to savers over {shown.r.days} days.
          <TxLinks txs={shown.r.txs} />
        </div>
      )}

      {shown?.kind === "close" && (
        <div className="rounded-lg border border-ok-line bg-ok-soft px-3 py-2 text-sm text-ok">
          Campaign closed. Unspent budget returned to the sponsor: {usd(shown.r.returnedUsd)}.
          <TxLinks txs={shown.r.txs} />
        </div>
      )}
    </section>
  );
}
