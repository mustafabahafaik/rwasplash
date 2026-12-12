// POST /api/demo/reset: republish the vault's accepted NAV with a new as_of, then vault.sync_nav.
import { resetNav, runDemo } from "@/lib/server/demo";

export async function POST() {
  return runDemo("reset", resetNav);
}
