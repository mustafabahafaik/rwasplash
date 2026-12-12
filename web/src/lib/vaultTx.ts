// Vault previews (read-only) and signed vault transactions (connected wallet).
import { contract, rpc } from "@stellar/stellar-sdk";
import { config } from "./config";
import { vaultClient, view } from "./contracts";
import { FriendlyError, simulationMessage } from "./errors";
import { passkeySignAndSubmit } from "./passkey";
import { isContractAddress } from "./passkeyConfig";
import { signTransaction } from "./wallet";

/** 0.5 % slippage: min_shares / min_out = preview x 0.995. */
export const withSlippage = (v: bigint) => (v * BigInt(995)) / BigInt(1000);

export async function previewDeposit(usdc: bigint): Promise<bigint> {
  return view((await vaultClient()).preview_deposit({ usdc }));
}

export async function previewWithdraw(shares: bigint): Promise<{ usdc: bigint; fee: bigint }> {
  return view((await vaultClient()).preview_withdraw_instant({ shares }));
}

/** USDC value of `shares` at the accepted NAV (queue preview: the request-time value). */
export async function previewValue(shares: bigint): Promise<bigint> {
  return view((await vaultClient()).value_of({ shares }));
}

/**
 * Shares to burn for a dollar amount, from the user's own share balance and
 * its current value. Rounds down; the whole balance when the amount covers it.
 */
export function sharesForAmount(amount: bigint, shares: bigint, value: bigint): bigint {
  if (amount <= BigInt(0) || shares <= BigInt(0) || value <= BigInt(0)) return BigInt(0);
  if (amount >= value) return shares;
  return (shares * amount) / value;
}

export type TxStep = "build" | "sign" | "submit";
export type TxOutcome<T> = { hash?: string; result: T };

/**
 * Simulate, then ask the connected wallet to sign, then send and wait for the result.
 * A failing simulation throws a FriendlyError before anything is signed.
 */
async function run<T>(
  address: string,
  call: (v: Awaited<ReturnType<typeof vaultClient>>) => Promise<contract.AssembledTransaction<T>>,
  onStep: (s: TxStep) => void,
): Promise<TxOutcome<T>> {
  onStep("build");
  if (isContractAddress(address)) return runPasskey(address, call, onStep);
  const vault = await vaultClient({
    publicKey: address,
    signTransaction: async (xdr: string) => ({ signedTxXdr: await signTransaction(xdr, address) }),
  });
  const tx = await call(vault);
  if (tx.simulation && rpc.Api.isSimulationError(tx.simulation)) {
    throw new FriendlyError(simulationMessage(tx.simulation));
  }
  onStep("sign");
  // force: a call that ends up changing little (process_queue with nothing to
  // settle, a zero release) can look read-only to the SDK; the user still
  // asked for it, so sign and send it anyway.
  await tx.sign({ force: true });
  onStep("submit");
  const sent = await tx.send();
  return { hash: sent.sendTransactionResponse?.hash, result: sent.result };
}

/**
 * Passkey smart account (C address): simulate without a source account, sign
 * the auth entries with the passkey and submit fee-free through /api/relay
 * (OpenZeppelin Channels pays). The return value is read from the ledger.
 */
async function runPasskey<T>(
  address: string,
  call: (v: Awaited<ReturnType<typeof vaultClient>>) => Promise<contract.AssembledTransaction<T>>,
  onStep: (s: TxStep) => void,
): Promise<TxOutcome<T>> {
  const vault = await vaultClient();
  const tx = await call(vault);
  if (tx.simulation && rpc.Api.isSimulationError(tx.simulation)) {
    throw new FriendlyError(simulationMessage(tx.simulation));
  }
  onStep("sign");
  const hash = await passkeySignAndSubmit(address, tx);
  onStep("submit");
  const done = await new rpc.Server(config.rpcUrl).pollTransaction(hash, { attempts: 20 });
  if (done.status !== rpc.Api.GetTransactionStatus.SUCCESS) throw new FriendlyError("The transaction did not go through on testnet.");
  const result = done.returnValue ? (vault.spec.funcResToNative(tx.options.method, done.returnValue) as T) : (undefined as T);
  return { hash, result };
}

export function deposit(address: string, usdc: bigint, minShares: bigint, onStep: (s: TxStep) => void) {
  return run(address, (v) => v.deposit({ user: address, usdc_amount: usdc, min_shares: minShares }), onStep);
}

export function withdrawInstant(address: string, shares: bigint, minOut: bigint, onStep: (s: TxStep) => void) {
  return run(address, (v) => v.withdraw_instant({ user: address, shares, min_out: minOut }), onStep);
}

export async function previewBuy(usdc: bigint): Promise<bigint> {
  return view((await vaultClient()).preview_buy({ usdc_amount: usdc }));
}

export function buyUstry(address: string, usdc: bigint, minOut: bigint, onStep: (s: TxStep) => void) {
  return run(address, (v) => v.buy_ustry({ buyer: address, usdc_amount: usdc, min_ustry_out: minOut }), onStep);
}

export function requestWithdraw(address: string, shares: bigint, onStep: (s: TxStep) => void) {
  return run(address, (v) => v.request_withdraw({ user: address, shares }), onStep);
}

/** Permissionless; the connected wallet signs and pays the fee. */
export function processQueue(address: string, maxItems: number, onStep: (s: TxStep) => void) {
  return run(address, (v) => v.process_queue({ max_items: maxItems }), onStep);
}

export function claimRequest(address: string, id: bigint, onStep: (s: TxStep) => void) {
  return run(address, (v) => v.claim({ id }), onStep);
}

export function claimRewards(address: string, onStep: (s: TxStep) => void) {
  return run(address, (v) => v.claim_rewards({ user: address }), onStep);
}

export function releaseRewards(address: string, onStep: (s: TxStep) => void) {
  return run(address, (v) => v.release({ user: address }), onStep);
}
