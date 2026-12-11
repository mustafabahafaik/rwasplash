import {
  Account,
  BASE_FEE,
  Contract,
  Keypair,
  TransactionBuilder,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import { config, SCALE } from "./config";

const server = new rpc.Server(config.rpcUrl);

/**
 * Read-only contract call: builds a throwaway transaction and simulates it.
 * Nothing is signed or submitted, so any (even unfunded) source account works.
 */
export async function readContract<T>(
  contractId: string,
  method: string,
  args: xdr.ScVal[] = [],
): Promise<T> {
  const source = new Account(Keypair.random().publicKey(), "0");
  const tx = new TransactionBuilder(source, {
    fee: BASE_FEE,
    networkPassphrase: config.networkPassphrase,
  })
    .addOperation(new Contract(contractId).call(method, ...args))
    .setTimeout(30)
    .build();

  const sim = await server.simulateTransaction(tx);
  if (rpc.Api.isSimulationError(sim)) throw new Error(sim.error);
  if (!sim.result) throw new Error(`No result from ${method}`);
  return scValToNative(sim.result.retval) as T;
}

type RawNav = { nav: bigint; as_of: bigint };

export type Nav = { nav: number; asOf: Date };

/** USTRY NAV from MockEtherfuse, e.g. { nav: 1.07, asOf: Date } */
export async function getNav(): Promise<Nav> {
  const raw = await readContract<RawNav>(config.contracts.etherfuse, "nav");
  return { nav: Number(raw.nav) / SCALE, asOf: new Date(Number(raw.as_of) * 1000) };
}
