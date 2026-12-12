// Shape shared by the server loader and the meter components.

export type DeadCapital = {
  /** "live": read from Stellar mainnet Horizon; "snapshot": data/dead-capital.json. */
  source: "live" | "snapshot";
  /** ISO date-time (live) or date (snapshot) of the numbers. */
  asOf: string;
  /** All USTRY issued on Stellar, in dollars. */
  issuedUsd: number;
  /** USTRY held in Soroban contracts plus AMM liquidity pools, in dollars. */
  defiUsd: number;
  /** Raw units behind the dollar figures (live only). */
  units?: { supply: number; contracts: number; pools: number };
  /** Dollars per USTRY used for the conversion (live only). */
  priceUsd?: number;
  sourceLabel: string;
  sourceUrl: string;
  note: string;
};
