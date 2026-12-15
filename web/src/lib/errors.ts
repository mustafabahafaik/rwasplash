// Turns contract, wallet and network failures into short English messages.
// Raw errors are logged to the console only, never shown in the UI.
//
// Vault codes mirror contracts/vault/src/errors.rs (VaultError). Contract
// error codes are per contract, so "#10" from the vault (UserCapExceeded) and
// "#10" from the USDC token (balance too low) mean different things: the
// failing contract is read from the simulation's diagnostic events.
import { StrKey, rpc, scValToNative, xdr } from "@stellar/stellar-sdk";
import { config } from "./config";
import { isContractAddress } from "./passkeyConfig";
import { getStoredAddress, WalletError, walletName } from "./wallet";

/** What to do when an instant exit hits a daily cap (the limits reset each demo-clock day). */
export const CAP_HINT = "Try a smaller amount, use the queue instead, or press “+1 day” in the demo panel.";

export const VAULT_ERRORS: Record<number, string> = {
  1: "The amount is too large for the vault to process.", // MathOverflow
  2: "Enter an amount greater than zero.", // InvalidAmount
  3: "The minimum deposit is 1 USDC.", // BelowMinDeposit
  4: "Deposits are paused: the vault is in exit-only mode after a NAV drop. Withdrawals stay open.", // ExitOnly
  5: "NAV is stale: the T-bill price has not been updated in the last 36 hours, so deposits and instant withdrawals are paused.", // StaleNav
  6: "The price moved while you were confirming (more than 0.5%). Check the new preview and try again.", // Slippage
  7: "This amount is too small to process. Try a larger amount.", // ZeroOutput
  8: "The first deposit into the vault must be larger. Try a bigger amount.", // DepositTooSmall
  9: `Exceeds today's instant limit for the whole vault. ${CAP_HINT}`, // DailyCapExceeded
  10: `Exceeds today's instant limit for your account. ${CAP_HINT}`, // UserCapExceeded
  11: "The vault's cash buffer cannot pay this instantly right now. Try a smaller amount.", // UseQueue
  12: "The vault is misconfigured (oracle mismatch). Please contact the team.", // OracleMismatch
  13: "The T-bill price is outside the allowed range. Please try again later.", // NavOutOfBand
  14: "There is no newer T-bill price to accept.", // NoNewNav
  15: "Only a price drop can be force-accepted.", // NotADrop
  // Pause and withdrawal queue
  16: "The vault is paused by the guardian: deposits and instant withdrawals are stopped. Queue withdrawals still work.", // Paused
  17: "A queued withdrawal must be worth at least $1.", // BelowMinWithdraw
  18: "You already have 3 open withdrawal requests. Claim one before making another.", // TooManyRequests
  19: "This withdrawal request was not found.", // RequestNotFound
  20: "This request has not been settled yet. Use “Process queue” first.", // NotSettled
  21: "This request was already claimed.", // AlreadyClaimed
  // Reward campaigns
  22: "A reward campaign is already running. A new one can start after it ends.", // EpochActive
  23: "The reward campaign has not ended yet.", // EpochNotEnded
  24: "There is no open reward campaign.", // NoEpoch
  25: "The campaign length must be between 1 hour and 365 days.", // InvalidDuration
  // buy_ustry
  26: "The minimum purchase is 1 USDC.", // BelowMinBuy
  27: "Exceeds today's USTRY purchase limit for the vault. Try a smaller amount or come back tomorrow.", // BuyCapExceeded
  28: "The vault does not hold enough USTRY for this purchase. Try a smaller amount.", // InsufficientUstry
  29: "USTRY sales are paused: the price feed shows a value the vault has not accepted.", // OracleAbovePrice
  30: "Price update pending. Try again in a minute.", // NavPending
};

/** Stellar Asset Contract (USDC) error codes. */
const TOKEN_ERRORS: Record<number, string> = {
  6: "Your Stellar account was not found on testnet. Use “Get test USDC” first.",
  8: "Enter an amount greater than zero.",
  10: "Not enough USDC in your wallet.",
  11: "USDC is frozen for your account.",
  13: "Your account has no USDC trustline. Use “Get test USDC” first.",
};

const GENERIC = "Something went wrong. Please try again.";

/** An error whose message is already safe to show. */
export class FriendlyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FriendlyError";
  }
}

/** Decoded topics of one diagnostic event (symbols, contract ids, error codes). */
type Topic = { symbol?: string; contract?: string; errorCode?: number };

function topicsOf(ev: unknown): Topic[] {
  const topics = (ev as { event?: { body?: { v0?: { topics?: xdr.ScVal[] } } } })?.event?.body?.v0?.topics ?? [];
  return topics.map((t) => {
    try {
      const raw = t as unknown as { type?: string; error?: { contractCode?: number } };
      if (raw.type === "scvError") return { errorCode: raw.error?.contractCode };
      const n = scValToNative(t);
      if (typeof n === "string") return { symbol: n };
      if (n instanceof Uint8Array && n.length === 32) {
        return { contract: StrKey.encodeContract(n as unknown as Parameters<typeof StrKey.encodeContract>[0]) };
      }
    } catch {
      // Unknown topic type: ignore it.
    }
    return {};
  });
}

/**
 * Which contract raised which code: replay the fn_call / fn_return events as
 * a call stack; at the first "error" event the top of the stack failed.
 */
export function failingContract(events: unknown[] | undefined): { contract?: string; code: number } | undefined {
  const stack: string[] = [];
  for (const ev of events ?? []) {
    const [kind, second] = topicsOf(ev);
    if (kind?.symbol === "fn_call") stack.push(second?.contract ?? "");
    else if (kind?.symbol === "fn_return") stack.pop();
    else if (kind?.symbol === "error" && typeof second?.errorCode === "number") {
      return { contract: stack[stack.length - 1], code: second.errorCode };
    }
  }
  return undefined;
}

function contractMessage(contract: string | undefined, code: number): string {
  if (contract === config.contracts.usdc) return TOKEN_ERRORS[code] ?? "The USDC transfer failed.";
  if (contract === config.contracts.etherfuse || contract === config.contracts.ustry) {
    return "The vault could not move funds into T-bills right now. Please try again later.";
  }
  return VAULT_ERRORS[code] ?? GENERIC;
}

/** Message for a failed simulation (nothing was signed or sent). */
export function simulationMessage(sim: rpc.Api.SimulateTransactionErrorResponse): string {
  console.error("Simulation failed:", sim.error);
  const hit = failingContract(sim.events as unknown[]);
  if (hit) return contractMessage(hit.contract, hit.code);
  const m = /Error\(Contract, #(\d+)\)/.exec(sim.error);
  return m ? contractMessage(config.contracts.vault, Number(m[1])) : GENERIC;
}

/** /api/relay (OpenZeppelin Channels) did not take a fee-sponsored passkey transaction. */
export class RelayError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RelayError";
  }
}

/** Messages for WebAuthn failures (the browser's DOMException names, kept by Smart Account Kit) and the relay. */
function passkeyMessage(e: unknown): string | undefined {
  // Smart Account Kit may wrap the browser's error: look through the causes too.
  for (let x = e, i = 0; x instanceof Error && i < 5; x = x.cause, i++) {
    switch (x.name) {
      case "NotAllowedError":
      case "AbortError":
        return "The passkey prompt was closed or timed out. Try again, or use a Stellar wallet below.";
      case "InvalidStateError":
        return "This device already has a RWASplash passkey. Use “I already have a passkey for this site”.";
      case "NotSupportedError":
      case "SecurityError":
        return "This browser can't use passkeys. Try Chrome, Safari or Edge, or a Stellar wallet.";
      case "RelayError":
        return "The fee sponsor is busy. Try again in a minute.";
    }
    if (/webauthn is not supported/i.test(x.message)) {
      return "This browser can't use passkeys. Try Chrome, Safari or Edge, or a Stellar wallet.";
    }
    // SmartAccountErrorCode.WALLET_NOT_FOUND / CREDENTIAL_NOT_FOUND
    const code = (x as { code?: unknown }).code;
    if (code === 2003 || code === 3001) {
      return "No RWASplash account was found for this passkey. Create a new passkey instead.";
    }
  }
  return undefined;
}

/**
 * Message for anything thrown while building, signing, sending or waiting.
 * `address`: the account that acted (default: the connected one).
 */
export function friendlyError(e: unknown, address: string | null = getStoredAddress()): string {
  if (e instanceof FriendlyError) return e.message;
  console.error(e);

  const passkey = passkeyMessage(e);
  if (passkey) return passkey;

  const name = e instanceof Error ? e.name : "";
  const msg = e instanceof Error ? e.message : String(e);

  if ((e instanceof WalletError && e.code === -4) || name === "UserRejectedError" || /reject|declin|denied|cancel/i.test(msg)) {
    return `You cancelled the request in ${walletName()}.`;
  }
  if (/not on Testnet/i.test(msg)) return msg; // already names the wallet: "Switch <Wallet> to Testnet."
  if (/wallet not found|Freighter not found|not connected|not installed/i.test(msg)) {
    return `${walletName()} is not available. Unlock or install it and try again.`;
  }
  if (name === "TransactionStillPendingError") {
    return "The transaction is still pending. Check the explorer in a minute; your balances refresh automatically.";
  }
  if (/insufficient|tx_insufficient_balance|txInsufficientBalance/i.test(msg)) {
    // Passkey accounts (C...) never pay a fee: the only balance they can run out of is USDC.
    if (address && isContractAddress(address)) return "Not enough USDC.";
    return "Not enough XLM to pay the network fee. Use “Get test USDC” to fund the account.";
  }
  if (/tx_bad_seq|txBadSeq/i.test(msg)) return "Your account sequence changed. Please try again.";
  if (/failed to fetch|network|timeout|ECONN|503|502/i.test(msg)) {
    return "Could not reach Stellar testnet. Check your connection and try again.";
  }
  const m = /Error\(Contract, #(\d+)\)/.exec(msg);
  if (m) return contractMessage(config.contracts.vault, Number(m[1]));
  return GENERIC;
}
