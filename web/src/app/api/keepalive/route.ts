// GET or POST /api/keepalive: keeps the testnet NAV fresh for visitors who come
// days after the last deploy. Reads first; only when the accepted NAV is 12 h
// or older does the nav-updater re-post it (same value, new date) and the vault
// sync it. No auth: its only effect is refreshing a stale NAV, which is harmless.
// Called by the Vercel cron (web/vercel.json, GET, once a day) and lazily by
// the browser when a page sees an old NAV. The write path is rate limited.
import { connection } from "next/server";
import { SCALE } from "@/lib/config";
import { rateLimited, takeSlot } from "@/lib/server/rateLimit";
import { DemoFailure } from "@/lib/server/demo";
import { navAgeHours, needsRefresh, readNavAge, refreshNav } from "@/lib/server/keepalive";

const ROUTE = "keepalive";

async function handle(): Promise<Response> {
  await connection(); // per request, never at build time
  try {
    const age = await readNavAge();
    if (!needsRefresh(age)) {
      return Response.json({ refreshed: false, navAgeHours: navAgeHours(age), nav: Number(age.nav) / SCALE });
    }
    const wait = takeSlot(ROUTE);
    if (wait > 0) return rateLimited(wait);
    return Response.json(await refreshNav(age));
  } catch (e) {
    if (e instanceof DemoFailure) return Response.json({ error: e.message }, { status: e.status });
    console.error("keepalive failed:", e);
    return Response.json({ error: "The NAV refresh failed on testnet. Try again in a minute." }, { status: 502 });
  }
}

export const GET = handle;
export const POST = handle;
