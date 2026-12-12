"use client";

import { useState, useSyncExternalStore } from "react";
import { config } from "@/lib/config";
import { getStoredAddress, subscribeAddress } from "@/lib/wallet";
import { useDashboard } from "@/hooks/useDashboard";
import WalletButton from "./WalletButton";
import SiteHeader from "./SiteHeader";
import BalancePanel from "./BalancePanel";
import GetTestUsdc from "./GetTestUsdc";
import DepositForm from "./DepositForm";
import WithdrawPanel from "./WithdrawPanel";
import RewardsCard from "./RewardsCard";
import StatusBanners from "./StatusBanners";
import RecentTxs, { type SessionTx } from "./RecentTxs";
import DemoPanel from "./DemoPanel";

export default function SavingsApp() {
  // undefined on the server and during hydration, then the remembered address (or null).
  const address = useSyncExternalStore(subscribeAddress, getStoredAddress, () => undefined);
  const [message, setMessage] = useState<{ error?: string; warning?: string }>({});
  const [refreshKey, setRefreshKey] = useState(0);
  const [txs, setTxs] = useState<SessionTx[]>([]);

  // After any transaction: remember it (last 5) and refresh balances now.
  const recordTx = (tx?: Omit<SessionTx, "id" | "at">) => {
    if (tx) setTxs((prev) => [{ ...tx, id: Date.now() + Math.random(), at: new Date() }, ...prev].slice(0, 5));
    setRefreshKey((k) => k + 1);
  };

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col gap-8 px-6 py-10">
      <SiteHeader right={<WalletButton address={address} onMessage={setMessage} />} />

      {message.error && <p className="text-sm text-red-400">{message.error}</p>}
      {message.warning && (
        <p className="rounded-lg border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-300" role="alert">
          {message.warning}
        </p>
      )}

      {!config.contracts.vault ? (
        <p className="text-sm text-neutral-500">Vault not deployed yet: run scripts\deploy-vault.ps1</p>
      ) : address === undefined ? null : address === null ? (
        <section className="rounded-xl border border-neutral-800 p-8 text-center">
          <p className="text-lg font-medium">Connect your wallet</p>
          <p className="mt-2 text-sm text-neutral-400">
            Any Stellar wallet set to Testnet: Varial (formerly Freighter), xBull, Albedo (no extension needed), LOBSTR, Hana or
            Rabet. Then see your balances and get test USDC.
          </p>
        </section>
      ) : (
        <Connected address={address} refreshKey={refreshKey} txs={txs} onTx={recordTx} />
      )}

      <footer className="mt-auto text-xs text-neutral-500">
        Testnet demo; no real funds. Yield is not guaranteed. Rewards are a limited sponsor campaign, not
        interest. Not available to US persons.
      </footer>
    </main>
  );
}

type ConnectedProps = {
  address: string;
  refreshKey: number;
  txs: SessionTx[];
  onTx: (tx?: Omit<SessionTx, "id" | "at">) => void;
};

function Connected({ address, refreshKey, txs, onTx }: ConnectedProps) {
  const { data, error } = useDashboard(address, refreshKey);
  return (
    <>
      <StatusBanners data={data} />
      <GetTestUsdc address={address} onDone={onTx} />
      <BalancePanel data={data} error={error} />
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <DepositForm address={address} data={data} onDone={onTx} />
        <WithdrawPanel address={address} data={data} onDone={onTx} />
      </div>
      <RewardsCard address={address} data={data} onDone={onTx} />
      <DemoPanel address={address} onChanged={() => onTx()} />
      <RecentTxs txs={txs} />
    </>
  );
}
