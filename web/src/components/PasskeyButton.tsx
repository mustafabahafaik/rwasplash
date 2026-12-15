"use client";

// "Continue with passkey (no wallet, no XLM)": the first time it creates a
// passkey (Windows Hello, Touch ID, a phone...) and deploys a smart account
// for it, fee-free via /api/relay; after that it reconnects with the same
// passkey. The smart account address (C...) becomes the connected account.
import ArrowRight from "./ArrowRight";
import { useState, useSyncExternalStore } from "react";
import { connectPasskey } from "@/lib/passkey";
import { rememberPasskey } from "@/lib/wallet";

const KNOWN_KEY = "rwasplash.passkey.account";

const subscribe = (l: () => void) => {
  window.addEventListener("storage", l);
  return () => window.removeEventListener("storage", l);
};
const readKnown = () => {
  try {
    return window.localStorage.getItem(KNOWN_KEY);
  } catch {
    return null;
  }
};

type Props = { onMessage: (msg: { error?: string; warning?: string }) => void };

export default function PasskeyButton({ onMessage }: Props) {
  const known = useSyncExternalStore(subscribe, readKnown, () => null);
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (create: boolean) => {
    onMessage({});
    setBusy(create ? "Creating your passkey and smart account (the relayer pays the fee)…" : "Waiting for your passkey…");
    try {
      const address = await connectPasskey(create);
      if (!address) return; // prompt closed
      try {
        window.localStorage.setItem(KNOWN_KEY, address);
      } catch {
        // Storage blocked: the session still works until reload.
      }
      rememberPasskey(address);
    } catch (e) {
      console.error("passkey:", e);
      onMessage({ error: `Passkey: ${e instanceof Error ? e.message : String(e)}` });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mt-4 flex flex-col items-center gap-2">
      <button
        type="button"
        onClick={() => run(!known)}
        disabled={!!busy}
        className="group inline-flex items-center gap-2 text-sm font-medium text-text underline decoration-pink-strong decoration-1 underline-offset-[6px] hover:decoration-text disabled:opacity-60"
      >
        Continue with passkey (no wallet, no XLM)
        <ArrowRight className="transition-transform group-hover:translate-x-1" />
      </button>
      {busy ? (
        <p className="text-xs text-neutral-400" role="status">
          {busy}
        </p>
      ) : (
        <button
          type="button"
          onClick={() => run(!!known)}
          className="text-xs text-neutral-500 underline hover:text-neutral-300"
        >
          {known ? "Create a new passkey instead" : "I already have a passkey for this site"}
        </button>
      )}
      <p className="max-w-md text-xs text-neutral-600">
        Testnet experiment: a passkey smart account (OpenZeppelin, via Smart Account Kit). Every transaction, exits
        included, is fee-sponsored by OpenZeppelin Relayer Channels.
      </p>
    </div>
  );
}
