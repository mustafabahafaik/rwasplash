const usdFmt = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const numFmt = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Fixed-point integer (bigint) to a JS number for display. */
export const fromUnits = (v: bigint, decimals: number) => Number(v) / 10 ** decimals;

/** $1,234.56 */
export const usd = (v: number) => usdFmt.format(v);

/** 1,234.56 */
export const amount = (v: number) => numFmt.format(v);

/** GABC…WXYZ */
export const shortAddress = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;

/**
 * "12.5" -> 125000000n for 7 decimals. Exact (no floats). null when the text
 * is not a plain non-negative decimal or has more decimals than allowed.
 */
export function parseUnits(text: string, decimals: number): bigint | null {
  const t = text.trim().replace(/,/g, "");
  if (!/^\d*(\.\d*)?$/.test(t) || t === "" || t === ".") return null;
  const [whole, frac = ""] = t.split(".");
  if (frac.length > decimals) return null;
  return BigInt((whole || "0") + frac.padEnd(decimals, "0"));
}

/** 125000000n (7 decimals) -> "12.5", for filling an input. */
export function unitsToInput(v: bigint, decimals: number): string {
  const s = v.toString().padStart(decimals + 1, "0");
  const whole = s.slice(0, -decimals);
  const frac = s.slice(-decimals).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

const shareFmt = new Intl.NumberFormat("en-US", { minimumFractionDigits: 4, maximumFractionDigits: 4 });

/** spUSD shares (10 decimals) -> "1.2345 spUSD" */
export const spusd = (shares: bigint) => `${shareFmt.format(fromUnits(shares, 10))} spUSD`;

/** The vault mode as shown to people. */
export const modeLabel = (mode: "Normal" | "ExitOnly") => (mode === "Normal" ? "Normal" : "Exit-only");

/** The one date format of /usage (and the README): 2026-12-15 15:09 UTC. */
export const utcDateTime = (d: Date) => `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
