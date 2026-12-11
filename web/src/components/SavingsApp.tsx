"use client";

import Link from "next/link";
import { useState, useSyncExternalStore } from "react";
import { config } from "@/lib/config";
import { getStoredAddress, subscribeAddress } from "@/lib/wallet";
import WalletButton from "./WalletButton";
import BalancePanel from "./BalancePanel";
import GetTestUsdc from "./GetTestUsdc";

export default function SavingsApp() {
  // undefined on the server and during hydration, then the remembered address (or null).
  const address = useSyncExternalStore(subscribeAddress, getStoredAddress, () => undefined);
  const [message, setMessage] = useState<{ error?: string; warning?: string }>({});
  const [refreshKey, setRefreshKey] = useState(0);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col gap-8 px-6 py-10">
      <header className="flex items-center justify-between gap-4">
        <Link href="/" className="text-xl font-bold tracking-tight">
          RWASplash
        </Link>
        <WalletButton address={address} onMessage={setMessage} />
      </header>

      {message.error && <p className="text-sm text-red-400">{message.error}</p>}
      {message.warning && <p className="text-sm text-amber-400">{message.warning}</p>}

      {!config.contracts.vault ? (
        <p className="text-sm text-neutral-500">Vault not deployed yet: run scripts\deploy-vault.ps1</p>
      ) : address === undefined ? null : address === null ? (
        <section className="rounded-xl border border-neutral-800 p-8 text-center">
          <p className="text-lg font-medium">Connect your wallet</p>
          <p className="mt-2 text-sm text-neutral-400">
            Use Freighter on Testnet to see your balances and get test USDC.
          </p>
        </section>
      ) : (
        <>
          <GetTestUsdc address={address} onDone={() => setRefreshKey((k) => k + 1)} />
          <BalancePanel address={address} refreshKey={refreshKey} />
        </>
      )}

      <footer className="mt-auto text-xs text-neutral-500">
        Testnet demo; no real funds. Yield is not guaranteed. Rewards are a limited sponsor campaign, not
        interest. Not available to US persons.
      </footer>
    </main>
  );
}
