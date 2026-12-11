// Classic ledger reads over RPC. "Not found" returns false/null; an RPC or
// network failure throws, so it is never mistaken for a missing entry.
import { Asset, Keypair, rpc, xdr } from "@stellar/stellar-sdk";

export async function accountExists(server: rpc.Server, address: string): Promise<boolean> {
  const key = xdr.LedgerKey.account(
    new xdr.LedgerKeyAccount({ accountId: Keypair.fromPublicKey(address).xdrAccountId() }),
  );
  const res = await server.getLedgerEntries(key);
  return res.entries.length > 0;
}

/** Trustline balance in stroops, or null when the account does not trust `asset`. */
export async function trustlineBalance(server: rpc.Server, address: string, asset: Asset): Promise<bigint | null> {
  const key = xdr.LedgerKey.trustline(
    new xdr.LedgerKeyTrustLine({
      accountId: Keypair.fromPublicKey(address).xdrAccountId(),
      asset: asset.toTrustLineXdrObject(),
    }),
  );
  const res = await server.getLedgerEntries(key);
  const entry = res.entries[0];
  if (!entry) return null;
  if (entry.val.type !== "trustline") throw new Error(`Unexpected ledger entry type ${entry.val.type}`);
  return BigInt(entry.val.value.balance.toString());
}
