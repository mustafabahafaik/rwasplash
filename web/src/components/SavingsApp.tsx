"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { PAGE_FRAME } from "@/lib/layout";
import { config } from "@/lib/config";
import { connectWallet, getStoredAddress, subscribeAddress } from "@/lib/wallet";
import ArrowRight from "./ArrowRight";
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

  const { data, error } = useDashboard(address ?? null, refreshKey);
  const refreshing = useNavKeepalive(
    data ? Math.floor(data.navAsOf.getTime() / 1000) : undefined,
    data ? Math.floor(data.now.getTime() / 1000) : undefined,
    () => recordTx(),
  );

  // Two columns from 1024px: the main column (balances, deposit / withdraw, rewards, history) and a sticky
  // side column (guide, test USDC, demo controls, contracts). Below 1024px both column wrappers dissolve
  // (display: contents) and `order` interleaves their cards into one column: guide and test USDC first.
  const main = !address ? (
    // also the server render and the first paint (address not read yet): the page keeps its layout
    <div data-guest-view={address === undefined ? "" : undefined} className="order-3 grid min-w-0 items-start gap-8 @3xl:grid-cols-2">
      <ConnectCard onMessage={setMessage} />
      <PublicVaultPanel refreshKey={refreshKey} />
    </div>
  ) : (
    <>
      <div className="order-3 flex min-w-0 flex-col gap-4">
        <StatusBanners data={data} />
        {refreshing && (
          <p className="text-xs text-amber-400" role="status">
            {REFRESHING_NAV}
          </p>
        )}
        <BalancePanel data={data} error={error} />
      </div>
      <div className="order-4 grid min-w-0 gap-4 sm:grid-cols-2">
        <div id="deposit" className="flex min-w-0 scroll-mt-6 [&>*]:flex-1">
          <DepositForm address={address} data={data} onDone={recordTx} />
        </div>
        <div id="withdraw" className="flex min-w-0 scroll-mt-6 [&>*]:flex-1">
          <WithdrawPanel address={address} data={data} onDone={recordTx} />
        </div>
      </div>
      <div className="order-5 min-w-0">
        <RewardsCard address={address} data={data} onDone={recordTx} />
      </div>
      <div className="order-7 min-w-0">
        <RecentTxs txs={txs} />
      </div>
    </>
  );

  return (
    <main id="top" className={`${PAGE_FRAME} flex min-h-screen min-w-0 flex-col gap-8 py-8`}>
      <SiteHeader right={<WalletButton address={address} onMessage={setMessage} />} />

      {message.error && <p className="text-sm text-red-400">{message.error}</p>}
      {message.warning && (
        <p className="rounded-lg border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-300" role="alert">
          {message.warning}
        </p>
      )}

      {!config.contracts.vault ? (
        <p className="text-sm text-neutral-500">Vault not deployed yet: run scripts\deploy-vault.ps1</p>
      ) : (
        <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start xl:grid-cols-[minmax(0,1fr)_400px]">
          <div className="@container contents lg:flex lg:min-w-0 lg:flex-col lg:gap-8">{main}</div>
          <aside
            aria-label="Guide and demo"
            className="contents [scrollbar-width:thin] lg:sticky lg:top-6 lg:col-start-2 lg:row-start-1 lg:flex lg:max-h-[calc(100svh-3rem)] lg:min-w-0 lg:flex-col lg:gap-6 lg:overflow-y-auto lg:overscroll-contain"
          >
            <div className="order-1 min-w-0">
              <TryItGuide signals={guideSignals(address ?? null, data, txs, demo)} />
            </div>
            <div id="get-test-usdc" className="order-2 min-w-0 scroll-mt-6">
              <GetTestUsdc address={address ?? null} onDone={recordTx} />
            </div>
            <div className="order-6 min-w-0">
              <DemoPanel address={address ?? null} onChanged={() => recordTx()} onDone={onDemoDone} />
            </div>
            <div className="order-8 min-w-0">
              <OnChainContracts />
            </div>
          </aside>
        </div>
      )}

      <footer className="mt-auto text-xs text-neutral-500">
        Testnet demo; no real funds. Yield is not guaranteed. Rewards are a limited sponsor campaign, not interest. Not
        available to US persons.
      </footer>
    </main>
  );
}

/** Not connected: the passkey first (no wallet, no XLM), any Stellar wallet second. */
function ConnectCard({ onMessage }: { onMessage: (m: { error?: string; warning?: string }) => void }) {
  const [busy, setBusy] = useState(false);
  const useWallet = async () => {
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
  return (
    <section
      id="connect-wallet"
      className="card flex min-w-0 scroll-mt-6 flex-col gap-6 rounded-xl border border-neutral-800 p-8"
      aria-labelledby="connect-heading"
    >
      <div>
        <h2 id="connect-heading" className="text-4xl">
          Start saving
        </h2>
        <p className="mt-3 max-w-[46ch] text-neutral-400">
          Deposit test USDC, earn T-bill yield at the vault&apos;s NAV and withdraw small amounts instantly. Then
          see your balances here.
        </p>
      </div>
      <PasskeyButton onMessage={onMessage} />
      <div className="border-t border-neutral-800 pt-5">
        <button
          type="button"
          onClick={useWallet}
          disabled={busy}
          className="group inline-flex items-center gap-2 font-medium text-text underline decoration-pink-strong decoration-1 underline-offset-[6px] hover:decoration-text disabled:opacity-60"
        >
          {busy ? "Opening wallets…" : "or use a Stellar wallet"}
          <ArrowRight className="transition-transform group-hover:translate-x-1" />
        </button>
        <p className="mt-2 text-xs text-neutral-500">
          Set to Testnet: Varial (formerly Freighter), xBull, Albedo (no extension needed), LOBSTR, Hana or Rabet.
        </p>
      </div>
    </section>
  );
}
