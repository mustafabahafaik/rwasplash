// Testnet demo actions, server side only. They sign with the deployer (the
// MockEtherfuse admin), nav-updater, sponsor and usdc-issuer keys from
// web/.env.local, which must never reach the browser: this module is server-only.
import "server-only";
import { Asset, BASE_FEE, Keypair, Operation, TransactionBuilder, contract, rpc, scValToNative } from "@stellar/stellar-sdk";
import { config, SCALE } from "@/lib/config";
import { etherfuseClient, usdcClient, vaultClient, view, type SignerOptions } from "@/lib/contracts";
import { accountExists, trustlineBalance } from "@/lib/ledger";
import { rateLimited, takeSlot } from "@/lib/server/rateLimit";
import type {
  AdvanceResult,
  AttackResult,
  CloseCampaignResult,
  DemoTx,
  FundCampaignResult,
  NavRejectReason,
  ResetResult,
  SyncOutcome,
} from "@/lib/demoTypes";

/** APR used by "+N days": 3.5 %, the assumed USTRY net yield. */
const DEMO_APR_BPS = 350;
/** The attack NAV: 1.31, a +22 % jump from 1.07 (CLAUDE.md test 9). */
const ATTACK_NAV = BigInt(13_100_000);
/** "+N days" stops above this oracle NAV (the vault's own band ends at 1.50). */
const MAX_DEMO_NAV = BigInt(13_000_000);
/** "+N days" stops once the demo clock is more than 5 years ahead (NAV is then about 1.27, still under MAX_DEMO_NAV). */
const MAX_DEMO_AHEAD_DAYS = 1_825;

export const demoEnabled = () => process.env.DEMO_MODE?.trim() === "true";

/** An error with an HTTP status and a message that is safe to show. */
export class DemoFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export type SecretName = "DEMO_ADMIN_SECRET" | "NAV_UPDATER_SECRET" | "SPONSOR_SECRET" | "USDC_ISSUER_SECRET";

export function keypair(envName: SecretName): Keypair {
  const secret = process.env[envName]?.trim();
  if (!secret) throw new DemoFailure(500, `Demo is not configured: ${envName} is missing in web/.env.local.`);
  try {
    return Keypair.fromSecret(secret);
  } catch {
    throw new DemoFailure(500, `Demo is not configured: ${envName} is not a valid secret key.`);
  }
}

export function signer(envName: SecretName): SignerOptions {
  const kp = keypair(envName);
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

export async function send<T>(label: string, txPromise: Promise<contract.AssembledTransaction<T>>): Promise<Sent<T>> {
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
export async function freshAsOf(after: bigint): Promise<bigint> {
  const ef = await etherfuseClient();
  for (let i = 0; i < 15; i++) {
    const now = await view(ef.now());
    if (now > after) return now;
    await sleep(2_000);
  }
  throw new DemoFailure(504, "The testnet clock did not move forward. Try again in a few seconds.");
}

// ---------------------------------------------------------------- actions

/**
 * "Reset demo": republish the NAV the vault accepted, with a new date, then sync it.
 * That is the only value that always works: a fixed default such as 1.07 could be a
 * > 5 % drop, which the vault refuses (NavPending) until the guardian steps in.
 * The clock is NOT reset and cannot be: MockEtherfuse only adds to its offset, and the
 * vault's timestamps (NAV, queue, vesting) rely on time never going back. Only a new
 * deployment (scripts/fresh-deploy.ps1) starts again at +0 days.
 */
export async function resetNav(): Promise<ResetResult> {
  const info = await navInfo();
  const asOf = await freshAsOf(info.oracle_as_of > info.as_of ? info.oracle_as_of : info.as_of);
  const ef = await etherfuseClient(signer("NAV_UPDATER_SECRET"));
  const set = await send("Reset demo: oracle set_nav", ef.set_nav({ nav: info.nav, as_of: asOf }));
  const synced = await syncNav("Reset demo: vault sync_nav");
  return { nav: toNav(info.nav), sync: synced.sync, txs: [set.tx, synced.tx] };
}

/** Keeps repeated "+N days" clicks from pushing the shared demo out of its useful range. */
function assertWithinDemoLimits(info: { oracle_nav: bigint; now: bigint }) {
  if (info.oracle_nav > MAX_DEMO_NAV) {
    throw new DemoFailure(409, "Demo limit reached, press Reset demo.");
  }
  // vault now() = ledger time + demo offset, and the ledger follows real time within seconds.
  const aheadDays = (Number(info.now) - Date.now() / 1000) / DAY_SECS;
  if (aheadDays > MAX_DEMO_AHEAD_DAYS) {
    // Reset demo cannot lift this one (see resetNav), so do not send people there.
    throw new DemoFailure(
      409,
      `Demo limit reached: the shared demo clock is already ${Math.floor(aheadDays)} days ahead and cannot go back. Everything else still works.`,
    );
  }
}

export async function advance(days: number): Promise<AdvanceResult> {
  let info = await navInfo();
  assertWithinDemoLimits(info);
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
  const result: AdvanceResult = { kind: "advance", days, before, after, sync: synced.sync, txs: [adv.tx, synced.tx], resetFirst };
  try {
    const renewed = await renewEndedCampaign();
    if (renewed) {
      result.campaignRenewed = true;
      result.txs.push(...renewed.txs);
    }
  } catch (e) {
    // The clock did move: report that, and let the next advance (or the keepalive) retry the campaign.
    console.error("demo advance: campaign renewal failed", e);
    result.campaignError = "The sponsor campaign ended and could not be renewed. Use “Fund campaign” to start a new one.";
  }
  return result;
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
      e instanceof DemoFailure ? e.message : "Restoring the NAV failed. Use “Reset demo” to try again.";
  }
  return result;
}

// ---------------------------------------------------------------- reward campaign

/** Demo campaign: 1,000 USDC streamed over 30 days. */
const CAMPAIGN_USDC = BigInt(1_000 * SCALE);
const CAMPAIGN_DAYS = 30;
const DAY_SECS = 86_400;

const server = () => new rpc.Server(config.rpcUrl);

/** USDC value of `shares` at the vault's accepted NAV, in dollars. */
async function sharesToUsd(shares: bigint): Promise<number> {
  if (shares <= BigInt(0)) return 0;
  return Number(await view((await vaultClient()).value_of({ shares }))) / SCALE;
}

const daysLeft = (end: bigint, now: bigint) => Math.max(0, Number(end - now) / DAY_SECS);

/** The sponsor is a classic G account: create it and its USDC trustline if missing. */
async function prepareSponsor(sponsor: Keypair): Promise<{ asset: Asset; txs: DemoTx[] }> {
  const issuer = keypair("USDC_ISSUER_SECRET");
  const asset = new Asset("USDC", issuer.publicKey());
  if (asset.contractId(config.networkPassphrase) !== config.contracts.usdc) {
    throw new DemoFailure(500, "Demo is not configured: USDC_ISSUER_SECRET does not match NEXT_PUBLIC_USDC_ID.");
  }
  const s = server();
  const txs: DemoTx[] = [];
  if (!(await accountExists(s, sponsor.publicKey()))) {
    await s.fundAddress(sponsor.publicKey(), config.friendbotUrl);
    txs.push({ label: "Sponsor account funded by friendbot" });
  }
  if ((await trustlineBalance(s, sponsor.publicKey(), asset)) === null) {
    const account = await s.getAccount(sponsor.publicKey());
    const tx = new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: config.networkPassphrase })
      .addOperation(Operation.changeTrust({ asset }))
      .setTimeout(180)
      .build();
    tx.sign(sponsor);
    const sent = await s.sendTransaction(tx);
    if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
      console.error("demo sponsor changeTrust:", sent);
      throw new DemoFailure(502, "The sponsor's USDC trustline could not be added. Try again.");
    }
    const final = await s.pollTransaction(sent.hash, { attempts: 30 });
    if (final.status !== rpc.Api.GetTransactionStatus.SUCCESS) {
      throw new DemoFailure(502, "The sponsor's USDC trustline did not go through. Try again.");
    }
    txs.push({ label: "Sponsor: USDC trustline", hash: sent.hash });
  }
  return { asset, txs };
}

/** Sponsor (SPONSOR_SECRET) funds a 1,000 USDC, 30-day campaign; tops up its USDC first if needed. */
export async function fundCampaign(): Promise<FundCampaignResult> {
  const vault = await vaultClient();
  const [info, nav, paused] = await Promise.all([view(vault.reward_info()), view(vault.nav_info()), view(vault.paused())]);
  if (info.active) {
    const left = daysLeft(info.end, nav.now);
    throw new DemoFailure(409, `A campaign is already running (${left.toFixed(1)} days left). Close it after it ends.`);
  }
  if (paused) throw new DemoFailure(409, "The vault is paused: campaigns cannot be funded right now.");
  const mode = typeof nav.mode === "string" ? nav.mode : nav.mode.tag;
  if (mode !== "Normal") throw new DemoFailure(409, "The vault is in exit-only mode: campaigns cannot be funded.");
  if (!nav.fresh) throw new DemoFailure(409, "The NAV is stale. Use “Reset demo” first, then fund the campaign.");

  const sponsorKp = keypair("SPONSOR_SECRET");
  const sponsor = sponsorKp.publicKey();
  const { asset, txs } = await prepareSponsor(sponsorKp);

  // Out of USDC: mint 1,000 test USDC to the sponsor.
  const balance = (await trustlineBalance(server(), sponsor, asset)) ?? BigInt(0);
  if (balance < CAMPAIGN_USDC) {
    const usdc = await usdcClient(signer("USDC_ISSUER_SECRET"));
    const minted = await send("Sponsor: mint 1,000 test USDC", usdc.mint({ to: sponsor, amount: CAMPAIGN_USDC }));
    txs.push(minted.tx);
  }

  const v = await vaultClient(signer("SPONSOR_SECRET"));
  const funded = await send(
    "Sponsor: fund_epoch (1,000 USDC, 30 days)",
    v.fund_epoch({ sponsor, usdc_amount: CAMPAIGN_USDC, duration_secs: BigInt(CAMPAIGN_DAYS * DAY_SECS) }),
  );
  txs.push(funded.tx);

  const after = await view((await vaultClient()).reward_info());
  return {
    kind: "fund",
    epochId: after.epoch_id,
    usdc: Number(CAMPAIGN_USDC) / SCALE,
    budgetUsd: await sharesToUsd(after.budget),
    days: CAMPAIGN_DAYS,
    txs,
  };
}

/** Permissionless close_epoch (signed by the sponsor key) once the campaign has ended. */
export async function closeCampaign(): Promise<CloseCampaignResult> {
  const vault = await vaultClient();
  const [info, nav] = await Promise.all([view(vault.reward_info()), view(vault.nav_info())]);
  if (!info.sponsor) throw new DemoFailure(409, "There is no campaign yet. Fund one first.");
  if (info.closed) throw new DemoFailure(409, "The last campaign is already closed.");
  if (nav.now < info.end) {
    const left = daysLeft(info.end, nav.now);
    throw new DemoFailure(409, `The campaign is still running: ${left.toFixed(1)} days left. Use “+7 days” / “+30 days” first.`);
  }
  const v = await vaultClient(signer("SPONSOR_SECRET"));
  const closed = await send("close_epoch", v.close_epoch());
  return {
    kind: "close",
    epochId: info.epoch_id,
    returnedUsd: await sharesToUsd(closed.result),
    txs: [closed.tx],
  };
}

/**
 * Once the last campaign has ended: close it (if nobody did) and fund the next one, so there is
 * always a campaign to show. Does nothing while one runs or before the first one. Safe to repeat.
 */
export async function renewEndedCampaign(): Promise<{ txs: DemoTx[] } | undefined> {
  const info = await view((await vaultClient()).reward_info());
  if (!info.sponsor || info.active) return undefined;
  const txs: DemoTx[] = [];
  if (!info.closed) txs.push(...(await closeCampaign()).txs);
  txs.push(...(await fundCampaign()).txs);
  return { txs };
}

// ---------------------------------------------------------------- route glue

/**
 * 404 unless DEMO_MODE=true; 429 when `route` ran less than 20 s ago; one
 * action at a time; only safe messages leave the server.
 */
export async function runDemo(route: string, fn: () => Promise<object>): Promise<Response> {
  if (!demoEnabled()) return new Response("Not found", { status: 404 });
  const wait = takeSlot(route);
  if (wait > 0) return rateLimited(wait);
  try {
    return Response.json(await exclusive(fn));
  } catch (e) {
    if (e instanceof DemoFailure) return Response.json({ error: e.message }, { status: e.status });
    console.error("demo action failed:", e);
    return Response.json({ error: "The demo action failed on testnet. Try again in a few seconds." }, { status: 502 });
  }
}
