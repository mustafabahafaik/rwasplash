// Vault previews (read-only) and signed vault transactions (Freighter).
import { contract, rpc } from "@stellar/stellar-sdk";
import { vaultClient, view } from "./contracts";
import { FriendlyError, simulationMessage } from "./errors";
import { signTransaction } from "./wallet";

/** 0.5 % slippage: min_shares / min_out = preview x 0.995. */
export const withSlippage = (v: bigint) => (v * BigInt(995)) / BigInt(1000);

export async function previewDeposit(usdc: bigint): Promise<bigint> {
  return view((await vaultClient()).preview_deposit({ usdc }));
}

export async function previewWithdraw(shares: bigint): Promise<{ usdc: bigint; fee: bigint }> {
  return view((await vaultClient()).preview_withdraw_instant({ shares }));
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
 * Simulate, then ask Freighter to sign, then send and wait for the result.
 * A failing simulation throws a FriendlyError before anything is signed.
 */
async function run<T>(
  address: string,
  call: (v: Awaited<ReturnType<typeof vaultClient>>) => Promise<contract.AssembledTransaction<T>>,
  onStep: (s: TxStep) => void,
): Promise<TxOutcome<T>> {
  onStep("build");
  const vault = await vaultClient({
    publicKey: address,
    signTransaction: async (xdr: string) => ({ signedTxXdr: await signTransaction(xdr, address) }),
  });
  const tx = await call(vault);
  if (tx.simulation && rpc.Api.isSimulationError(tx.simulation)) {
    throw new FriendlyError(simulationMessage(tx.simulation));
  }
  onStep("sign");
  await tx.sign();
  onStep("submit");
  const sent = await tx.send();
  return { hash: sent.sendTransactionResponse?.hash, result: sent.result };
}

export function deposit(address: string, usdc: bigint, minShares: bigint, onStep: (s: TxStep) => void) {
  return run(address, (v) => v.deposit({ user: address, usdc_amount: usdc, min_shares: minShares }), onStep);
}

export function withdrawInstant(address: string, shares: bigint, minOut: bigint, onStep: (s: TxStep) => void) {
  return run(address, (v) => v.withdraw_instant({ user: address, shares, min_out: minOut }), onStep);
}
