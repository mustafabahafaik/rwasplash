"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { config } from "@/lib/config";
import { getStoredAddress, subscribeAddress } from "@/lib/wallet";
import { useDashboard } from "@/hooks/useDashboard";
import { REFRESHING_NAV, useNavKeepalive } from "@/hooks/useNavKeepalive";
import WalletButton from "./WalletButton";
import SiteHeader from "./SiteHeader";
import BalancePanel from "./BalancePanel";
import GetTestUsdc from "./GetTestUsdc";
import DepositForm from "./DepositForm";
import WithdrawPanel from "./WithdrawPanel";
import RewardsCard from "./RewardsCard";
import StatusBanners from "./StatusBanners";
import RecentTxs, { type SessionTx } from "./RecentTxs";
import DemoPanel, { type DemoDone } from "./DemoPanel";
import TryItGuide, { type GuideSignals } from "./TryItGuide";
import PublicVaultPanel from "./PublicVaultPanel";
import PasskeyButton from "./PasskeyButton";
import OnChainContracts from "./OnChainContracts";
import type { Dashboard } from "@/lib/dashboard";

/** Demo actions finished in this page view (for the guide). */
type DemoSeen = { advanced30: boolean; attacked: boolean };

function guideSignals(
  address: string | null,
  data: Dashboard | null,
  txs: SessionTx[],
  demo: DemoSeen,
): GuideSignals {
  const ran = (kind: SessionTx["kind"]) => txs.some((t) => t.kind === kind);
  return {
    connected: !!address,
    hasUsdc: (data?.usdc ?? 0) > 0 || ran("Test USDC"),
    hasShares: (data?.shares ?? 0) > 0 || ran("Deposit"),
    advanced30: demo.advanced30,
    withdrew: ran("Instant withdrawal"),
    attacked: demo.attacked,
  };
}

export default function SavingsApp() {
  // undefined on the server and during hydration, then the remembered address (or null).
  const address = useSyncExternalStore(
    subscribeAddress,
    getStoredAddress,
    () => undefined,
  );
  // The head script marks html[data-wallet] when a wallet is remembered, which hides the guest view's
  // first paint (no flash of "Connect your wallet"); drop the mark once we know there is none.
  useEffect(() => {
    if (address === null) document.documentElement.removeAttribute("data-wallet");
  }, [address]);
  const [message, setMessage] = useState<{ error?: string; warning?: string }>(
    {},
  );
  const [refreshKey, setRefreshKey] = useState(0);
  const [txs, setTxs] = useState<SessionTx[]>([]);
  const [demo, setDemo] = useState<DemoSeen>({
    advanced30: false,
    attacked: false,
  });
  const onDemoDone = (r: DemoDone) =>
    setDemo((d) =>
      r.kind === "attack"
        ? { ...d, attacked: true }
        : r.days === 30
          ? { ...d, advanced30: true }
          : d,
    );

  // After any transaction: remember it (last 5) and refresh balances now.
  const recordTx = (tx?: Omit<SessionTx, "id" | "at">) => {
    if (tx)
      setTxs((prev) =>
        [
          { ...tx, id: Date.now() + Math.random(), at: new Date() },
          ...prev,
        ].slice(0, 5),
      );
    setRefreshKey((k) => k + 1);
  };

  return (
    <main
      id="top"
      className="mx-auto flex min-h-screen w-full min-w-0 max-w-4xl flex-col gap-8 px-4 py-10 sm:px-6"
    >
      <SiteHeader
        right={<WalletButton address={address} onMessage={setMessage} />}
      />

      {message.error && <p className="text-sm text-red-400">{message.error}</p>}
      {message.warning && (
        <p
          className="rounded-lg border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-300"
          role="alert"
        >
          {message.warning}
        </p>
      )}

      {!config.contracts.vault ? (
        <p className="text-sm text-neutral-500">
          Vault not deployed yet: run scripts\deploy-vault.ps1
        </p>
      ) : !address ? (
        // also the server render and the first paint (address not read yet): the page keeps its layout
        <div data-guest-view={address === undefined ? "" : undefined} className="contents">
          <TryItGuide signals={guideSignals(null, null, txs, demo)} />
          <section
            id="connect-wallet"
            className="scroll-mt-6 card rounded-xl border border-neutral-800 p-6 text-center sm:p-8"
          >
            <p className="text-lg font-medium">Connect your wallet</p>
            <p className="mt-2 text-sm text-neutral-400">
              Any Stellar wallet set to Testnet: Varial (formerly Freighter),
              xBull, Albedo (no extension needed), LOBSTR, Hana or Rabet. Then
              see your balances and get test USDC.
            </p>
            <PasskeyButton onMessage={setMessage} />
          </section>
          <PublicVaultPanel refreshKey={refreshKey} />
          <DemoPanel
            address={null}
            onChanged={() => recordTx()}
            onDone={onDemoDone}
          />
        </div>
      ) : (
        <Connected
          address={address}
          refreshKey={refreshKey}
          txs={txs}
          demo={demo}
          onTx={recordTx}
          onDemoDone={onDemoDone}
        />
      )}

      {config.contracts.vault && <OnChainContracts />}

      <footer className="mt-auto text-xs text-neutral-500">
        Testnet demo; no real funds. Yield is not guaranteed. Rewards are a
        limited sponsor campaign, not interest. Not available to US persons.
      </footer>
    </main>
  );
}

type ConnectedProps = {
  address: string;
  refreshKey: number;
  txs: SessionTx[];
  demo: DemoSeen;
  onTx: (tx?: Omit<SessionTx, "id" | "at">) => void;
  onDemoDone: (r: DemoDone) => void;
};

function Connected({
  address,
  refreshKey,
  txs,
  demo,
  onTx,
  onDemoDone,
}: ConnectedProps) {
  const { data, error } = useDashboard(address, refreshKey);
  const refreshing = useNavKeepalive(
    data ? Math.floor(data.navAsOf.getTime() / 1000) : undefined,
    data ? Math.floor(data.now.getTime() / 1000) : undefined,
    () => onTx(),
  );
  return (
    <>
      <TryItGuide signals={guideSignals(address, data, txs, demo)} />
      <StatusBanners data={data} />
      <div id="get-test-usdc" className="scroll-mt-6">
        <GetTestUsdc address={address} onDone={onTx} />
      </div>
      {refreshing && (
        <p className="text-xs text-amber-400" role="status">
          {REFRESHING_NAV}
        </p>
      )}
      <BalancePanel data={data} error={error} />
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <div id="deposit" className="min-w-0 scroll-mt-6">
          <DepositForm address={address} data={data} onDone={onTx} />
        </div>
        <div id="withdraw" className="min-w-0 scroll-mt-6">
          <WithdrawPanel address={address} data={data} onDone={onTx} />
        </div>
      </div>
      <RewardsCard address={address} data={data} onDone={onTx} />
      <DemoPanel
        address={address}
        onChanged={() => onTx()}
        onDone={onDemoDone}
      />
      <RecentTxs txs={txs} />
    </>
  );
}
