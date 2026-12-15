// NAV keepalive, server side only: the TypeScript twin of scripts/refresh-nav.ps1.
// The nav-updater (NAV_UPDATER_SECRET) re-posts the NAV with as_of = the mock's
// now(), then calls vault.sync_nav. Without it the NAV goes stale 36 h after the
// last update and the vault closes deposits and instant exits.
//
// It re-posts the vault's ACCEPTED NAV, not whatever the oracle shows: after an
// attack the oracle may still hold the refused 1.31, which sync_nav would refuse
// again. The value never changes, only its date, so this cannot move the price.
import "server-only";
import { SCALE } from "@/lib/config";
import { etherfuseClient, vaultClient, view } from "@/lib/contracts";
import { KEEPALIVE_AFTER_SECS } from "@/lib/keepaliveShared";
import { demoEnabled, DemoFailure, exclusive, freshAsOf, renewEndedCampaign, send, signer } from "@/lib/server/demo";

export type NavAge = { nav: bigint; asOf: bigint; oracleAsOf: bigint; ageSecs: number };

/** The vault's accepted NAV and its age on the demo clock (simulated read, nothing sent). */
export async function readNavAge(): Promise<NavAge> {
  const n = await view((await vaultClient()).nav_info());
  return { nav: n.nav, asOf: n.as_of, oracleAsOf: n.oracle_as_of, ageSecs: Number(n.now - n.as_of) };
}

export const needsRefresh = (a: NavAge) => a.ageSecs >= KEEPALIVE_AFTER_SECS;
const hours = (secs: number) => Math.round((secs / 3600) * 100) / 100;

/** Re-post and sync the NAV. A parallel refresh that wins first ("as_of not newer") counts as success. */
export async function refreshNav(before: NavAge) {
  try {
    return await exclusive(async () => {
      const asOf = await freshAsOf(before.oracleAsOf > before.asOf ? before.oracleAsOf : before.asOf);
      const ef = await etherfuseClient(signer("NAV_UPDATER_SECRET"));
      const set = await send("Keepalive: oracle set_nav", ef.set_nav({ nav: before.nav, as_of: asOf }));
      const vault = await vaultClient(signer("NAV_UPDATER_SECRET"));
      const synced = await send("Keepalive: vault sync_nav", vault.sync_nav());
      const after = await readNavAge();
      if (needsRefresh(after)) throw new DemoFailure(502, "The NAV refresh did not take. Try again in a minute.");
      // A campaign can also end while nobody presses "+N days": renew it here too.
      if (demoEnabled()) await renewEndedCampaign().catch((e) => console.error("keepalive: campaign renewal failed", e));
      return { refreshed: true, navAgeHours: hours(after.ageSecs), nav: Number(after.nav) / SCALE, txs: [set.tx, synced.tx] };
    });
  } catch (e) {
    // Someone else (another instance, the cron, a demo action) may have
    // refreshed it a moment earlier: then our set_nav is refused, but the
    // NAV is fresh, which is all this route is for.
    const after = await readNavAge().catch(() => null);
    if (after && !needsRefresh(after)) {
      return { refreshed: true, raced: true, navAgeHours: hours(after.ageSecs), nav: Number(after.nav) / SCALE };
    }
    throw e;
  }
}

export const navAgeHours = (a: NavAge) => hours(a.ageSecs);
