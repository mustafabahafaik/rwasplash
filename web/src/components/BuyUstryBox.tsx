"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";
import { DECIMALS } from "@/lib/config";
import type { BuyInfo } from "@/lib/contracts";
import { friendlyError } from "@/lib/errors";
import { addTrustline } from "@/lib/faucet";
import { amount, fromUnits, parseUnits, unitsToInput, usd } from "@/lib/format";
import { loadBuyer, type BuyerState } from "@/lib/usage";
import { buyUstry, previewBuy, withSlippage } from "@/lib/vaultTx";
import { getStoredAddress, subscribeAddress } from "@/lib/wallet";
import { usePreview } from "@/hooks/usePreview";
import TxStatus, { type Status } from "./TxStatus";
import WalletButton from "./WalletButton";
import { walletName } from "@/lib/wallet";
import { STEP_TEXT } from "./DepositForm";

type Props = {
  /** Current buy_info from the usage poll (null until the first read). */
  buy: BuyInfo | null;
  /** Called after a purchase so the usage numbers refresh right away. */
  onBought: () => void;
};

const dollars = (v: bigint) => usd(fromUnits(v, DECIMALS));

export default function BuyUstryBox({ buy, onBought }: Props) {
  const address = useSyncExternalStore(subscribeAddress, getStoredAddress, () => undefined);
  const [walletMsg, setWalletMsg] = useState<{ error?: string; warning?: string }>({});
  const [buyer, setBuyer] = useState<{ address: string; s: BuyerState } | null>(null);
  const [buyerError, setBuyerError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const busy = status.kind === "pending";

  useEffect(() => {
    if (!address) return;
    let alive = true;
    loadBuyer(address)
      .then((s) => {
        if (alive) {
          setBuyer({ address, s });
          setBuyerError(null);
        }
      })
      .catch((e) => alive && setBuyerError(friendlyError(e)));
    return () => {
      alive = false;
    };
  }, [address, reload]);

  const me = buyer && buyer.address === address ? buyer.s : null;
  const usdcIn = parseUnits(input, DECIMALS);
  const minBuy = buy?.min_buy ?? BigInt(0);
  const inRange = usdcIn !== null && usdcIn >= minBuy && usdcIn > BigInt(0);
  const preview = usePreview(inRange ? usdcIn : null, previewBuy, buy ? Number(buy.used_today) + reload : reload);

  let problem: string | null = null;
  if (buy && !buy.open)
    problem =
      buy.remaining_today < buy.min_buy
        ? "Today's purchase limit is used up. Come back tomorrow."
        : "Buying is closed right now: the vault is paused, in exit-only mode, its NAV is stale, or the price feed shows a value the vault has not accepted.";
  else if (input.trim() !== "" && usdcIn === null) problem = "Enter a valid amount (up to 7 decimals).";
  else if (usdcIn !== null && usdcIn > BigInt(0) && usdcIn < minBuy) problem = `The minimum purchase is ${dollars(minBuy)}.`;
  else if (usdcIn !== null && buy && usdcIn > buy.remaining_today)
    problem = `Exceeds today's purchase limit. You can buy up to ${dollars(buy.remaining_today)} today.`;
  else if (usdcIn !== null && me && me.usdc !== null && usdcIn > me.usdc) problem = "Exceeds your USDC balance.";
  else if (preview.value !== undefined && buy && preview.value > buy.ustry_available)
    problem = "The vault does not hold that much USTRY right now. Try a smaller amount.";
  else if (preview.error) problem = preview.error;

  const ready = !!me && me.accountExists && me.usdc !== null && me.ustry !== null;
  const canSubmit = ready && !!buy && !busy && !problem && inRange && preview.value !== undefined && preview.value > BigInt(0);

  const submit = async () => {
    if (!canSubmit || !address || usdcIn === null || preview.value === undefined) return;
    const minOut = withSlippage(preview.value);
    try {
      const { hash, result } = await buyUstry(address, usdcIn, minOut, (s) =>
        setStatus({ kind: "pending", text: STEP_TEXT[s] }),
      );
      setStatus({
        kind: "success",
        text: `Bought ${amount(fromUnits(result, DECIMALS))} USTRY for ${dollars(usdcIn)}.`,
        hash,
      });
      setInput("");
      setReload((r) => r + 1);
      onBought();
    } catch (e) {
      setStatus({ kind: "error", text: friendlyError(e) });
    }
  };

  const trust = async () => {
    if (!address || !me || busy) return;
    setStatus({ kind: "pending", text: `Approve the USTRY trustline in ${walletName()}…` });
    try {
      await addTrustline(address, me.ustryAsset.code, me.ustryAsset.issuer);
      setStatus({ kind: "success", text: "USTRY trustline added. You can buy now." });
      setReload((r) => r + 1);
    } catch (e) {
      setStatus({ kind: "error", text: friendlyError(e) });
    }
  };

  const price = buy ? fromUnits(buy.price, DECIMALS) : null;
  const nav = buy ? fromUnits(buy.nav, DECIMALS) : null;

  return (
    <section className="flex flex-col gap-4 card rounded-xl border border-neutral-800 p-5">
      <div>
        <h2 className="text-2xl font-semibold">Buy USTRY from the vault</h2>
        <p className="mt-1 text-sm text-neutral-400">
          Anyone can buy the vault&apos;s T-bills at NAV + 0.15%. The USDC refills the vault&apos;s cash buffer and the
          spread goes to savers. One way only: nobody can sell USTRY to the vault.
        </p>
      </div>

      {address === undefined ? null : !address ? (
        <div className="flex flex-wrap items-center gap-3">
          <WalletButton address={address} onMessage={setWalletMsg} />
          <span className="text-sm text-neutral-400">Connect a Stellar wallet set to Testnet to buy (Albedo works without an extension).</span>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {buyerError && <p className="text-sm text-red-400">Could not read your account: {buyerError}</p>}
          {!me && !buyerError && <p className="text-sm text-neutral-500">Reading your account…</p>}

          {me && (!me.accountExists || me.usdc === null) && (
            <p className="text-sm text-amber-400">
              You need test USDC first.{" "}
              <Link href="/app" className="underline">
                Open the app and use “Get test USDC”
              </Link>
              .
            </p>
          )}

          {me && me.accountExists && me.ustry === null && (
            <div className="flex flex-wrap items-center gap-3 rounded-lg border border-neutral-800 p-3 text-sm">
              <span className="text-neutral-300">Your account has no USTRY trustline yet.</span>
              <button
                type="button"
                onClick={trust}
                disabled={busy}
                className="rounded-lg border border-neutral-700 px-3 py-1.5 hover:bg-neutral-900 disabled:opacity-40"
              >
                Add USTRY trustline
              </button>
            </div>
          )}

          {me && me.accountExists && (
            <p className="text-xs text-neutral-500">
              Wallet: {me.usdc !== null ? dollars(me.usdc) : "no"} USDC ·{" "}
              {me.ustry !== null ? `${amount(fromUnits(me.ustry, DECIMALS))} USTRY` : "no USTRY trustline"}
            </p>
          )}

          <div className="flex items-baseline justify-between">
            <span className="text-sm text-neutral-400">You pay</span>
            {me?.usdc != null && (
              <button
                type="button"
                className="text-xs text-neutral-400 underline hover:text-neutral-200"
                onClick={() => {
                  const cap = buy && buy.remaining_today < me.usdc! ? buy.remaining_today : me.usdc!;
                  setInput(unitsToInput(cap, DECIMALS));
                }}
                disabled={busy}
              >
                Max
              </button>
            )}
          </div>
          <label className="flex items-center gap-2 rounded-lg border border-neutral-700 px-3 py-2 focus-within:border-neutral-400">
            <input
              inputMode="decimal"
              placeholder="0.00"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={busy}
              className="w-full bg-transparent font-mono text-lg outline-none"
              aria-label="USDC amount to spend on USTRY"
            />
            <span className="text-sm text-neutral-500">USDC</span>
          </label>

          <div className="flex flex-col gap-1 text-sm text-neutral-400">
            <p className="flex justify-between">
              <span>Price</span>
              <span className="font-mono">
                {price !== null && nav !== null ? `$${price.toFixed(7)} (NAV $${nav.toFixed(4)} + 0.15%)` : "…"}
              </span>
            </p>
            <p className="flex justify-between">
              <span>Left today (vault limit)</span>
              <span className="font-mono">{buy ? dollars(buy.remaining_today) : "…"}</span>
            </p>
            <p className="flex justify-between">
              <span>You get</span>
              <span className="font-mono text-neutral-200">
                {preview.value !== undefined
                  ? `${amount(fromUnits(preview.value, DECIMALS))} USTRY`
                  : preview.loading
                    ? "…"
                    : "-"}
              </span>
            </p>
          </div>
          {problem && <p className="text-sm text-amber-400">{problem}</p>}

          <button
            onClick={submit}
            disabled={!canSubmit}
            className="rounded-lg bg-primary shadow-soft px-4 py-2 text-sm font-medium text-on-primary hover:bg-primary-hi disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy ? "Working…" : "Buy USTRY"}
          </button>
          <p className="text-xs text-neutral-600">Minimum 1 USDC. Max slippage 0.5%.</p>
        </div>
      )}

      {walletMsg.error && <p className="text-sm text-red-400">{walletMsg.error}</p>}
      {walletMsg.warning && (
        <p className="rounded-lg border border-red-900 bg-red-950/40 px-3 py-2 text-sm text-red-300" role="alert">
          {walletMsg.warning}
        </p>
      )}
      <TxStatus status={status} />
    </section>
  );
}
