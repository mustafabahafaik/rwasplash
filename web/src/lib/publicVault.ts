// Vault-wide, read-only numbers that need no wallet: shown on /app before a
// wallet is connected. Simulated calls only; nothing is signed.
import { DECIMALS } from "./config";
import { modeTag, vaultClient, view } from "./contracts";
import { fromUnits } from "./format";

export type PublicVault = {
  nav: number;
  /** Demo-clock unix seconds of the accepted NAV and of "now". */
  navAsOf: number;
  now: number;
  navFresh: boolean;
  mode: "Normal" | "ExitOnly";
  paused: boolean;
  /** Total assets at the accepted NAV, dollars. */
  totalAssets: number;
  /** Liquid USDC in the vault (buffer) and its target, dollars. */
  buffer: number;
  bufferTarget: number;
  /** Instant-exit capacity left today and the daily cap, dollars. */
  remainingToday: number;
  dailyCap: number;
};

export async function loadPublicVault(): Promise<PublicVault> {
  const vault = await vaultClient();
  const [nav, tvl, buffer, paused] = await Promise.all([
    view(vault.nav_info()),
    view(vault.total_assets()),
    view(vault.buffer_info()),
    view(vault.paused()),
  ]);
  return {
    nav: fromUnits(nav.nav, DECIMALS),
    navAsOf: Number(nav.as_of),
    now: Number(nav.now),
    navFresh: nav.fresh,
    mode: modeTag(nav.mode),
    paused,
    totalAssets: fromUnits(tvl, DECIMALS),
    buffer: fromUnits(buffer.buffer, DECIMALS),
    bufferTarget: fromUnits(buffer.target, DECIMALS),
    remainingToday: fromUnits(buffer.remaining_today, DECIMALS),
    dailyCap: fromUnits(buffer.daily_cap, DECIMALS),
  };
}
