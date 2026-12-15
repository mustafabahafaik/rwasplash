"use client";

import { useEffect, useState } from "react";
import { connectWallet, disconnectWallet, networkWarning, usingPasskey, walletName } from "@/lib/wallet";
import { shortAddress } from "@/lib/format";

type Props = {
  /** undefined while the stored address is not read yet (server render and hydration). */
  address: string | null | undefined;
  onMessage: (msg: { error?: string; warning?: string }) => void;
};

export default function WalletButton({ address, onMessage }: Props) {
  const [busy, setBusy] = useState(false);

  // After a reload: re-check the stored wallet's network (wallets that can report it).
  useEffect(() => {
    if (!address) return;
    let alive = true;
    networkWarning().then((warning) => {
      if (alive && warning) onMessage({ warning });
    });
    return () => {
      alive = false;
    };
  }, [address, onMessage]);

  const connect = async () => {
    setBusy(true);
    onMessage({});
    try {
      const r = await connectWallet(); // opens the wallet picker; null = closed
      if (r) onMessage({ warning: r.warning });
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

  if (address) {
    return (
      <div className="flex items-center gap-3">
        <span className="text-xs text-neutral-500">{usingPasskey() ? "Passkey account" : walletName()}</span>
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

  // Also the server render and the first paint (address not read yet): most visitors are not connected,
  // so the bar does not move; for a remembered wallet [data-guest-view] keeps it hidden until it swaps.
  return (
    <button
      data-guest-view={address === undefined ? "" : undefined}
      onClick={connect}
      disabled={busy}
      className="rounded-[2px] bg-primary px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-hi disabled:opacity-60"
    >
      {busy ? "Connecting…" : "Connect wallet"}
    </button>
  );
}
