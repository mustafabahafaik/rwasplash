"use client";

import { config } from "@/lib/config";

export type Status =
  | { kind: "idle" }
  | { kind: "pending"; text: string }
  | { kind: "success"; text: string; hash?: string }
  | { kind: "error"; text: string };

export const explorerTx = (hash: string) => `${config.explorer}/tx/${hash}`;

export default function TxStatus({ status }: { status: Status }) {
  if (status.kind === "idle") return null;
  const tone =
    status.kind === "pending"
      ? "border-neutral-700 text-neutral-300"
      : status.kind === "success"
        ? "border-ok-line bg-ok-soft text-ok"
        : "border-danger-line bg-danger-soft text-danger";
  const label = status.kind === "pending" ? "Pending" : status.kind === "success" ? "Success" : "Error";
  return (
    <div className={`rounded-lg border px-3 py-2 text-sm ${tone}`} role="status" aria-live="polite">
      <span className="font-medium">{label}: </span>
      {status.kind === "pending" && <span className="mr-1 inline-block animate-pulse">●</span>}
      {status.text}
      {status.kind === "success" && status.hash && (
        <>
          {" "}
          <a className="underline hover:no-underline" href={explorerTx(status.hash)} target="_blank" rel="noreferrer">
            View on stellar.expert
          </a>
        </>
      )}
    </div>
  );
}
