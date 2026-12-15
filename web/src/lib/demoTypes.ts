// Shapes returned by the /api/demo/* route handlers (shared with the client).
// NAV values are plain numbers (e.g. 1.07); NAV is only displayed here.

export type DemoTx = { label: string; hash?: string };

export type NavRejectReason = "OutOfBand" | "IncreaseTooFast" | "DropTooLarge" | "FutureTimestamp";

export type SyncOutcome = {
  result: "Accepted" | "Unchanged" | "Rejected";
  /** Present when the vault published NavRejected. */
  reason?: NavRejectReason;
};

export type ResetResult = {
  /** The NAV the vault had accepted, now republished by the oracle with a new date. */
  nav: number;
  sync: SyncOutcome;
  txs: DemoTx[];
};

export type AdvanceResult = {
  kind: "advance";
  days: number;
  /** Vault NAV before and after. */
  before: number;
  after: number;
  sync: SyncOutcome;
  txs: DemoTx[];
  /** Set when a stuck attack NAV had to be reset first. */
  resetFirst?: ResetResult;
  /** The sponsor campaign had ended: it was closed and a new one funded. */
  campaignRenewed?: boolean;
  campaignError?: string;
};

export type AttackResult = {
  kind: "attack";
  proposed: number;
  /** Vault NAV before the attack and right after the rejected sync. */
  before: number;
  after: number;
  sync: SyncOutcome;
  txs: DemoTx[];
  /** The automatic NAV reset after the attack. */
  restore?: ResetResult;
  restoreError?: string;
};

export type FundCampaignResult = {
  kind: "fund";
  epochId: number;
  /** USDC the sponsor put in. */
  usdc: number;
  /** Campaign budget in dollars (sponsor deposit + accumulated reserve). */
  budgetUsd: number;
  days: number;
  txs: DemoTx[];
};

export type CloseCampaignResult = {
  kind: "close";
  epochId: number;
  /** Unspent budget sent back to the sponsor, in dollars. */
  returnedUsd: number;
  txs: DemoTx[];
};

export type DemoError = { error: string };
