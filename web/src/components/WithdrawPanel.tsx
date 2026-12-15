"use client";

import { useState } from "react";
import type { Dashboard } from "@/lib/dashboard";
import WithdrawForm from "./WithdrawForm";
import QueueForm from "./QueueForm";
import type { SessionTx } from "./RecentTxs";

type Props = {
  address: string;
  data: Dashboard | null;
  onDone: (tx: Omit<SessionTx, "id" | "at">) => void;
};

type Tab = "instant" | "queue";

export default function WithdrawPanel({ address, data, onDone }: Props) {
  const [tab, setTab] = useState<Tab>("instant");
  const open = data?.requests.length ?? 0;

  const tabButton = (t: Tab, label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === t}
      onClick={() => setTab(t)}
      className={`rounded-md px-3 py-1 text-sm ${
        tab === t ? "bg-primary shadow-soft font-medium text-on-primary" : "text-neutral-400 hover:text-neutral-200"
      }`}
    >
      {label}
    </button>
  );

  return (
    <section className="flex flex-col gap-3 card rounded-xl border border-neutral-800 p-6">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-medium">Withdraw</h2>
        <div role="tablist" className="flex gap-1 rounded-lg border border-neutral-800 p-0.5">
          {tabButton("instant", "Instant")}
          {tabButton("queue", open > 0 ? `Queue (${open})` : "Queue")}
        </div>
      </div>
      {/* Both stay mounted so a pending transaction keeps its status when switching tabs. */}
      <div hidden={tab !== "instant"}>
        <WithdrawForm address={address} data={data} onDone={onDone} />
      </div>
      <div hidden={tab !== "queue"}>
        <QueueForm address={address} data={data} onDone={onDone} />
      </div>
    </section>
  );
}
