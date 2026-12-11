"use client";

import { useState } from "react";
import { connectWallet, disconnectWallet } from "@/lib/wallet";
import { shortAddress } from "@/lib/format";

type Props = {
  /** undefined while the stored address is not read yet (first render). */
  address: string | null | undefined;
  onMessage: (msg: { error?: string; warning?: string }) => void;
};

export default function WalletButton({ address, onMessage }: Props) {
  const [busy, setBusy] = useState(false);

  const connect = async () => {
    setBusy(true);
    onMessage({});
    try {
      const { warning } = await connectWallet();
      onMessage({ warning });
    } catch (e) {
      onMessage({ error: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    onMessage({});
    await disconnectWallet();
  };

  if (address === undefined) return <div className="h-9 w-32" aria-hidden />;

  if (address) {
    return (
      <div className="flex items-center gap-3">
        <span className="rounded-lg border border-neutral-800 px-3 py-1.5 font-mono text-sm" title={address}>
          {shortAddress(address)}
        </span>
        <button
          onClick={disconnect}
          className="rounded-lg px-3 py-1.5 text-sm text-neutral-400 hover:bg-neutral-900 hover:text-neutral-100"
        >
          Disconnect
        </button>
      </div>
    );
  }

  return (
    <button
      onClick={connect}
      disabled={busy}
      className="rounded-lg bg-neutral-100 px-4 py-2 text-sm font-medium text-neutral-900 hover:bg-white disabled:opacity-60"
    >
      {busy ? "Connecting…" : "Connect wallet"}
    </button>
  );
}
