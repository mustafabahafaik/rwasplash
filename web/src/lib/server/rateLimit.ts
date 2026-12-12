// One request per route per 20 s, shared by all visitors. Guards the demo
// routes that sign testnet transactions with server-held keys, so a public
// deploy cannot be spammed into burning XLM fees or racing sequence numbers.
//
// In memory: it holds per server instance (and survives dev hot reloads).
// On Vercel, parallel instances each keep their own window; good enough for
// a testnet demo, not a security boundary.
import "server-only";

export const RATE_WINDOW_MS = 20_000;
export const RATE_LIMIT_MESSAGE = "Please wait a few seconds";

const g = globalThis as typeof globalThis & { __routeSlots?: Map<string, number> };
const slots = (g.__routeSlots ??= new Map<string, number>());

/** Seconds until `route` may run again, or 0 when it is free now. */
export function cooldown(route: string, now = Date.now()): number {
  const last = slots.get(route);
  if (last === undefined || now - last >= RATE_WINDOW_MS) return 0;
  return Math.ceil((RATE_WINDOW_MS - (now - last)) / 1000);
}

/** Takes the route's slot. Returns 0 on success, else seconds to wait. Synchronous, so parallel requests cannot both win. */
export function takeSlot(route: string): number {
  const now = Date.now();
  const wait = cooldown(route, now);
  if (wait === 0) slots.set(route, now);
  return wait;
}

/** The 429 reply: `{ status: "rate_limited", error, retryAfter }` plus a Retry-After header. */
export function rateLimited(retryAfter: number): Response {
  return Response.json(
    { status: "rate_limited", error: `${RATE_LIMIT_MESSAGE}: demo actions are limited to one every ${RATE_WINDOW_MS / 1000} s.`, retryAfter },
    { status: 429, headers: { "Retry-After": String(retryAfter) } },
  );
}
