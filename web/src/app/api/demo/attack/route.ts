// POST /api/demo/attack: nav-updater posts NAV 1.31, vault.sync_nav rejects it, then the NAV is reset.
import { attack, runDemo } from "@/lib/server/demo";

export async function POST() {
  return runDemo("attack", attack);
}
