// Browser side of "Get test USDC": calls /api/test-usdc and, when the account
// has no USDC trustline yet, has the connected wallet sign a changeTrust first.
import { Asset, BASE_FEE, Operation, TransactionBuilder, rpc } from "@stellar/stellar-sdk";
import { config } from "./config";
import { FriendlyError } from "./errors";
import { signTransaction, walletName } from "./wallet";

type FaucetReply =
  | { status: "minted"; amount: number; hash?: string; funded: boolean }
  | { status: "need_trustline"; code: string; issuer: string; funded: boolean }
  | { status: "limited"; nextAt: number }
  | { status: "rate_limited"; error: string; retryAfter: number }
  | { status: "error"; error: string };

export type FaucetResult =
  | { kind: "minted"; amount: number; hash?: string }
  | { kind: "limited"; nextAt: Date };

async function callFaucet(address: string): Promise<FaucetReply> {
  const res = await fetch("/api/test-usdc", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ address }),
  });
  try {
    return (await res.json()) as FaucetReply;
  } catch {
    return { status: "error", error: "The test USDC faucet is not responding. Try again in a minute." };
  }
}

/** The connected wallet signs a changeTrust for CODE:ISSUER, then we wait for it on-chain. */
export async function addTrustline(address: string, code: string, issuer: string) {
  const server = new rpc.Server(config.rpcUrl);
  const account = await server.getAccount(address);
  const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: config.networkPassphrase })
    .addOperation(Operation.changeTrust({ asset: new Asset(code, issuer) }))
    .setTimeout(180)
    .build();

  const signed = await signTransaction(tx.toXDR(), address);
  const sent = await server.sendTransaction(TransactionBuilder.fromXDR(signed, config.networkPassphrase));
  if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
    console.error("changeTrust send:", sent);
    throw new FriendlyError("The network did not accept the trustline transaction. Try again.");
  }
  const final = await server.pollTransaction(sent.hash, { attempts: 30 });
  if (final.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
    console.error("changeTrust result:", final);
    throw new FriendlyError("The trustline transaction did not go through. Try again.");
  }
}

export async function getTestUsdc(address: string, onStep: (step: string) => void): Promise<FaucetResult> {
  onStep("Checking your testnet account…");
  let reply = await callFaucet(address);

  if (reply.status === "need_trustline") {
    onStep(
      `${reply.funded ? "Account funded with test XLM. " : ""}Approve the USDC trustline in ${walletName()}…`,
    );
    await addTrustline(address, reply.code, reply.issuer);
    onStep("Trustline added. Minting 1,000 test USDC…");
    reply = await callFaucet(address);
  }

  switch (reply.status) {
    case "minted":
      return { kind: "minted", amount: reply.amount, hash: reply.hash };
    case "limited":
      return { kind: "limited", nextAt: new Date(reply.nextAt) };
    case "need_trustline":
      throw new FriendlyError("The USDC trustline is still missing. Try again in a few seconds.");
    case "rate_limited":
      throw new FriendlyError(`Please wait a few seconds (about ${reply.retryAfter} s) and try again.`);
    default:
      throw new FriendlyError(reply.error);
  }
}
