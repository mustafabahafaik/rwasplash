// The demo clock: MockEtherfuse.now() = ledger time + the offset that the
// "+7 / +30 days" buttons add. The vault uses it for NAV staleness, queue
// requests, campaigns and vesting, so their timestamps can lie far in the
// real future. Show them relative to the demo clock, never as calendar dates.
import { config } from "./config";
import { readContract } from "./stellar";

const MIN = 60;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Current demo time (unix seconds) from MockEtherfuse.now(). */
export async function demoNow(): Promise<number> {
  return Number(await readContract<bigint>(config.contracts.etherfuse, "now"));
}

/** "3 min", "5 h", "1 day", "63 days" for a non-negative number of seconds. */
export function span(secs: number): string {
  const s = Math.max(0, Math.round(secs));
  if (s < HOUR) {
    const m = Math.max(1, Math.round(s / MIN));
    return `${m} min`;
  }
  if (s < DAY) {
    const h = Math.round(s / HOUR);
    return `${h} h`;
  }
  const d = Math.round(s / DAY);
  return `${d} day${d === 1 ? "" : "s"}`;
}

/** "just now" / "2 days ago" for a demo-clock timestamp `then`, seen at demo time `now`. */
export function ago(then: number, now: number): string {
  const s = now - then;
  if (s < MIN) return "just now";
  return `${span(s)} ago`;
}

/** "in 63 days" / "now" for a demo-clock timestamp `at`, seen at demo time `now`. */
export function until(at: number, now: number): string {
  const s = at - now;
  if (s < MIN) return "now";
  return `in ${span(s)}`;
}

/** Whole days the demo clock runs ahead of real time (0 when it is not ahead). */
export function aheadDays(now: number, realMs = Date.now()): number {
  return Math.max(0, Math.round((now - realMs / 1000) / DAY));
}

/** Unix seconds of a Date (the dashboard keeps demo timestamps as Dates). */
export const secs = (d: Date) => Math.floor(d.getTime() / 1000);
