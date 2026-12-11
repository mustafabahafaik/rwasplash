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
