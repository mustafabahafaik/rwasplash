// Testnet demo actions, server side only. They sign with the deployer (the
// MockEtherfuse admin) and the nav-updater keys from web/.env.local, which
// must never reach the browser: this module is server-only.
import "server-only";
import { Keypair, contract, rpc, scValToNative } from "@stellar/stellar-sdk";
import { config, SCALE } from "@/lib/config";
import { etherfuseClient, vaultClient, view, type SignerOptions } from "@/lib/contracts";
import type {
  AdvanceResult,
  AttackResult,
  DemoTx,
  NavRejectReason,
  ResetResult,
  SyncOutcome,
} from "@/lib/demoTypes";

/** APR used by "+N days": 3.5 %, the assumed USTRY net yield. */
const DEMO_APR_BPS = 350;
/** The attack NAV: 1.31, a +22 % jump from 1.07 (CLAUDE.md test 9). */
const ATTACK_NAV = BigInt(13_100_000);

export const demoEnabled = () => process.env.DEMO_MODE === "true";

/** An error with an HTTP status and a message that is safe to show. */
export class DemoFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function signer(envName: "DEMO_ADMIN_SECRET" | "NAV_UPDATER_SECRET"): SignerOptions {
  const secret = process.env[envName];
  if (!secret) throw new DemoFailure(500, `Demo is not configured: ${envName} is missing in web/.env.local.`);
  let kp: Keypair;
  try {
    kp = Keypair.fromSecret(secret);
  } catch {
    throw new DemoFailure(500, `Demo is not configured: ${envName} is not a valid secret key.`);
  }
  return { publicKey: kp.publicKey(), ...contract.basicNodeSigner(kp, config.networkPassphrase) };
}

const toNav = (v: bigint) => Number(v) / SCALE;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- one at a time

const g = globalThis as typeof globalThis & { __demoBusy?: boolean };

/** Runs `fn` unless another demo action is running (then 409). */
export async function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  if (g.__demoBusy) throw new DemoFailure(409, "Another demo action is still running. Wait for it to finish.");
  g.__demoBusy = true;
  try {
    return await fn();
  } finally {
    g.__demoBusy = false;
  }
}

// ---------------------------------------------------------------- sending

type Sent<T> = { tx: DemoTx; result: T; response?: rpc.Api.GetTransactionResponse };

async function send<T>(label: string, txPromise: Promise<contract.AssembledTransaction<T>>): Promise<Sent<T>> {
  const tx = await txPromise;
  if (tx.simulation && rpc.Api.isSimulationError(tx.simulation)) {
    console.error(`demo ${label}: simulation failed`, tx.simulation.error);
    throw new DemoFailure(502, `${label} was refused by the contract. See the server log for details.`);
  }
  // force: a rejected sync_nav writes no storage (only the NavRejected event),
  // so the SDK would treat it as a read call and refuse to send it.
  const sent = await tx.signAndSend({ force: true });
  return {
    tx: { label, hash: sent.sendTransactionResponse?.hash },
    result: sent.result,
    response: sent.getTransactionResponse,
  };
}

/** The vault's NavRejected reason from the executed transaction's events. */
function rejectReason(response: rpc.Api.GetTransactionResponse | undefined): NavRejectReason | undefined {
  if (!response || response.status !== rpc.Api.GetTransactionStatus.SUCCESS) return undefined;
  for (const op of response.events?.contractEventsXdr ?? []) {
    for (const ev of op) {
      try {
        const body = (ev as unknown as { body: { v0: { topics: Parameters<typeof scValToNative>[0][]; data: Parameters<typeof scValToNative>[0] } } }).body.v0;
        if (scValToNative(body.topics[0]) !== "nav_rejected") continue;
        const data = scValToNative(body.data) as { reason?: unknown };
        const r = Array.isArray(data.reason) ? data.reason[0] : data.reason;
        return typeof r === "string" ? (r as NavRejectReason) : undefined;
      } catch {
        // Not a vault event we can decode: skip it.
      }
    }
  }
  return undefined;
}

async function syncNav(label: string): Promise<{ tx: DemoTx; sync: SyncOutcome }> {
  const vault = await vaultClient(signer("DEMO_ADMIN_SECRET"));
  const s = await send(label, vault.sync_nav());
  const result = typeof s.result === "string" ? s.result : s.result.tag;
  return { tx: s.tx, sync: { result, reason: result === "Rejected" ? rejectReason(s.response) : undefined } };
}

async function navInfo() {
  return view((await vaultClient()).nav_info());
}

/**
 * A timestamp on the oracle clock that is newer than `after`: set_nav needs
 * as_of > the last as_of and <= now, so wait for the next ledger if needed.
 */
async function freshAsOf(after: bigint): Promise<bigint> {
  const ef = await etherfuseClient();
  for (let i = 0; i < 15; i++) {
    const now = await view(ef.now());
    if (now > after) return now;
    await sleep(2_000);
  }
  throw new DemoFailure(504, "The testnet clock did not move forward. Try again in a few seconds.");
}

// ---------------------------------------------------------------- actions

/** Republish the NAV the vault accepted, with a new date, then sync it. */
export async function resetNav(): Promise<ResetResult> {
  const info = await navInfo();
  const asOf = await freshAsOf(info.oracle_as_of > info.as_of ? info.oracle_as_of : info.as_of);
  const ef = await etherfuseClient(signer("NAV_UPDATER_SECRET"));
  const set = await send("Reset NAV: oracle set_nav", ef.set_nav({ nav: info.nav, as_of: asOf }));
  const synced = await syncNav("Reset NAV: vault sync_nav");
  return { nav: toNav(info.nav), sync: synced.sync, txs: [set.tx, synced.tx] };
}

export async function advance(days: number): Promise<AdvanceResult> {
  let info = await navInfo();
  // After an attack the oracle may still publish a NAV the vault refused;
  // demo_advance would grow that value, so restore the accepted one first.
  let resetFirst: ResetResult | undefined;
  if (info.oracle_nav !== info.nav) {
    resetFirst = await resetNav();
    info = await navInfo();
  }
  const before = toNav(info.nav);

  const ef = await etherfuseClient(signer("DEMO_ADMIN_SECRET"));
  const adv = await send(`+${days} days: oracle demo_advance`, ef.demo_advance({ days, apr_bps: DEMO_APR_BPS }));
  const synced = await syncNav(`+${days} days: vault sync_nav`);
  const after = toNav((await navInfo()).nav);
  return { kind: "advance", days, before, after, sync: synced.sync, txs: [adv.tx, synced.tx], resetFirst };
}

export async function attack(): Promise<AttackResult> {
  const info = await navInfo();
  const before = toNav(info.nav);

  const asOf = await freshAsOf(info.oracle_as_of);
  const ef = await etherfuseClient(signer("NAV_UPDATER_SECRET"));
  const set = await send("Attack: oracle set_nav 1.31", ef.set_nav({ nav: ATTACK_NAV, as_of: asOf }));
  const synced = await syncNav("Attack: vault sync_nav");
  const after = toNav((await navInfo()).nav);

  const result: AttackResult = {
    kind: "attack",
    proposed: toNav(ATTACK_NAV),
    before,
    after,
    sync: synced.sync,
    txs: [set.tx, synced.tx],
  };
  try {
    result.restore = await resetNav();
  } catch (e) {
    console.error("demo attack: automatic reset failed", e);
    result.restoreError =
      e instanceof DemoFailure ? e.message : "Restoring the NAV failed. Use “Reset NAV” to try again.";
  }
  return result;
}

// ---------------------------------------------------------------- route glue

/** 404 unless DEMO_MODE=true; one action at a time; only safe messages leave the server. */
export async function runDemo(fn: () => Promise<object>): Promise<Response> {
  if (!demoEnabled()) return new Response("Not found", { status: 404 });
  try {
    return Response.json(await exclusive(fn));
  } catch (e) {
    if (e instanceof DemoFailure) return Response.json({ error: e.message }, { status: e.status });
    console.error("demo action failed:", e);
    return Response.json({ error: "The demo action failed on testnet. Try again in a few seconds." }, { status: 502 });
  }
}
