"use client";

import { useEffect, useState } from "react";
import { ATTACK_LABEL } from "@/lib/copy";

/**
 * "Try it in 60 seconds": six steps that tick themselves from data the page
 * already has (no extra contract calls). A step stays ticked once done
 * (localStorage, if available) until "Reset guide".
 */

export type GuideSignals = {
  connected: boolean;
  /** Wallet holds test USDC, or a "Test USDC" transaction ran this session. */
  hasUsdc: boolean;
  /** Wallet holds spUSD, or a deposit ran this session. */
  hasShares: boolean;
  /** "+30 days" returned from the demo route. */
  advanced30: boolean;
  /** An instant withdrawal ran this session. */
  withdrew: boolean;
  /** The attack button (ATTACK_LABEL) returned from the demo route. */
  attacked: boolean;
};

// short: the compact one-line label; text: the full step, as a tooltip
const STEPS: { key: keyof GuideSignals; short: string; text: string; target: string[] }[] = [
  {
    key: "connected",
    short: "Connect a wallet or passkey",
    text: "Connect a wallet set to Testnet, or “Continue with passkey” (no wallet, no XLM)",
    target: ["connect-wallet", "top"],
  },
  {
    key: "hasUsdc",
    short: "Get test USDC",
    text: "Get test USDC",
    target: ["get-test-usdc", "connect-wallet"],
  },
  {
    key: "hasShares",
    short: "Deposit 100 USDC",
    text: "Deposit 100 USDC",
    target: ["deposit", "connect-wallet"],
  },
  {
    key: "advanced30",
    short: "Press “+30 days”",
    text: "Press “+30 days” (yield and rewards accrue)",
    target: ["demo-controls"],
  },
  {
    key: "withdrew",
    short: "Withdraw $20 instantly",
    text: "Withdraw $20 instantly (paid now from the vault's USDC buffer)",
    target: ["withdraw", "connect-wallet"],
  },
  {
    key: "attacked",
    short: ATTACK_LABEL,
    text: `Press “${ATTACK_LABEL}”: the vault rejects it`,
    target: ["demo-controls"],
  },
];

const STORE_KEY = "rwasplash.guide.v1";
type Stored = { done: (keyof GuideSignals)[]; open: boolean };
const FRESH: Stored = { done: [], open: true };

function readStore(): Stored {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (raw) {
      const s = JSON.parse(raw) as Partial<Stored>;
      return {
        done: Array.isArray(s.done) ? s.done : [],
        open: s.open !== false,
      };
    }
  } catch {
    // Storage blocked or bad JSON: start fresh.
  }
  return FRESH;
}

function writeStore(s: Stored) {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(s));
  } catch {
    // Storage blocked: the guide still works for this page view.
  }
}

function go(ids: string[]) {
  for (const id of ids) {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
  }
}

export default function TryItGuide({ signals }: { signals: GuideSignals }) {
  // The server render and the first paint show the fresh guide (open, nothing done), so the page does
  // not jump; the stored state (browser-only) is read right after mount.
  const [store, setStore] = useState<Stored>(FRESH);

  useEffect(() => {
    setStore(readStore()); // eslint-disable-line react-hooks/set-state-in-effect -- read browser storage once after mount
  }, []);

  // Record newly finished steps (sticky).
  useEffect(() => {
    const fresh = STEPS.filter(
      (s) => signals[s.key] && !store.done.includes(s.key),
    ).map((s) => s.key);
    if (fresh.length === 0) return;
    const done = [...store.done, ...fresh];
    // The step that finishes the guide also folds it ("All done").
    const next = {
      done,
      open: done.length >= STEPS.length ? false : store.open,
    };
    writeStore(next);
    setStore(next); // eslint-disable-line react-hooks/set-state-in-effect -- derived from props, persisted
  }, [signals, store]);

  const update = (s: Stored) => {
    writeStore(s);
    setStore(s);
  };
  const isDone = (k: keyof GuideSignals) =>
    store.done.includes(k) || signals[k];
  const count = STEPS.filter((s) => isDone(s.key)).length;
  const allDone = count === STEPS.length;
  const shown = store.open;

  const reset = () => update({ done: [], open: true });
  const toggle = () => update({ ...store, open: !shown });

  return (
    <section
      className="rounded-xl border border-ok-line bg-ok-soft p-6"
      aria-label="Try it in 60 seconds"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={toggle}
          aria-expanded={shown}
          className="flex items-center gap-2 text-left text-sm font-medium"
        >
          <span aria-hidden className="inline-block w-3 text-neutral-500">
            {shown ? "▾" : "▸"}
          </span>
          {allDone ? (
            <span className="text-ok">
              Try it in 60 seconds · all done
            </span>
          ) : (
            <span>
              Try it in 60 seconds{" "}
              <span className="text-neutral-500">
                · {count}/{STEPS.length}
              </span>
            </span>
          )}
        </button>
        <button
          type="button"
          onClick={reset}
          className="text-xs text-neutral-500 underline hover:text-neutral-300"
        >
          Reset guide
        </button>
      </div>
      {shown && (
        <ol className="mt-3 flex flex-col gap-1.5 text-sm">
          {STEPS.map((s, i) => {
            const done = isDone(s.key);
            return (
              <li key={s.key} className="flex items-center gap-2">
                <span
                  aria-label={done ? "done" : "to do"}
                  className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[10px] ${
                    done
                      ? "border-ok-solid bg-ok-solid text-ink"
                      : "border-neutral-600 text-neutral-500"
                  }`}
                >
                  {done ? (
                    <svg viewBox="0 0 12 12" width="10" height="10" aria-label="done">
                      <path d="M2 6.5 5 9l5-6" fill="none" stroke="currentColor" strokeWidth="1.5" />
                    </svg>
                  ) : (
                    i + 1
                  )}
                </span>
                <span
                  title={s.text}
                  className={`min-w-0 flex-1 truncate ${done ? "text-neutral-500 line-through decoration-neutral-700" : ""}`}
                >
                  {s.short}
                </span>
                <button
                  type="button"
                  onClick={() => go(s.target)}
                  className="shrink-0 text-xs text-ok underline hover:text-ok"
                >
                  Go
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}
