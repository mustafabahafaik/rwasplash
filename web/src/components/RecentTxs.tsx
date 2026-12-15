"use client";

import { explorerTx } from "./TxStatus";

export type SessionTx = {
  id: number;
  kind:
    | "Deposit"
    | "Instant withdrawal"
    | "Queue request"
    | "Process queue"
    | "Queue claim"
    | "Rewards to vesting"
    | "Rewards released"
    | "Test USDC";
  amount: string;
  hash?: string;
  at: Date;
};

export default function RecentTxs({ txs }: { txs: SessionTx[] }) {
  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-medium">Your transactions this session</h2>
      {txs.length === 0 ? (
        <p className="card rounded-xl border border-neutral-800 p-6 text-sm text-neutral-500">No transactions yet.</p>
      ) : (
        <ul className="divide-y divide-neutral-900 card rounded-xl border border-neutral-800">
          {txs.map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-4 px-6 py-3 text-sm">
              <span className="w-36 text-neutral-300">{t.kind}</span>
              <span className="flex-1 font-mono">{t.amount}</span>
              <span className="text-xs text-neutral-500">{t.at.toLocaleTimeString("en-US")}</span>
              {t.hash ? (
                <a className="underline hover:text-neutral-200" href={explorerTx(t.hash)} target="_blank" rel="noreferrer">
                  View
                </a>
              ) : (
                <span className="text-neutral-600">-</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
