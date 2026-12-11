//! Every tunable number of the vault, in one place (CLAUDE.md "Constants").
//! Returned as-is by `SavingsVault::config()` so the UI never hardcodes them.

use soroban_sdk::contracttype;

/// 1.0 with 7 decimals: NAV scale and token unit (USDC, USTRY, spUSD).
pub const SCALE: i128 = 10_000_000;
pub const BPS: i128 = 10_000;
pub const DAY: u64 = 86_400;

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// NAV and token decimals scale.
    pub scale: i128,
    /// USDC kept liquid, in bps of total assets.
    pub buffer_target_bps: u32,
    /// `rebalance` only acts when the buffer is more than this far from target
    /// (bps of total assets). Stops dust-sized, rounding-losing round trips.
    pub rebalance_band_bps: u32,
    /// Smallest USDC amount `rebalance` will subscribe or redeem.
    pub min_rebalance: i128,
    /// Instant exit fee, bps of the withdrawn value. Stays in the vault.
    pub exit_fee_bps: u32,
    /// Instant exits per clock day, bps of total assets.
    pub daily_cap_bps: u32,
    /// Per-user daily cap = daily cap / this.
    pub user_cap_divisor: u32,
    /// NAV older than this (seconds) blocks deposits and instant exits.
    pub nav_max_staleness: u64,
    /// Max NAV increase per day of elapsed clock time, bps.
    pub nav_max_increase_bps_per_day: u32,
    /// Absolute NAV band.
    pub nav_min: i128,
    pub nav_max: i128,
    /// Drop above this (bps) is accepted but switches the vault to ExitOnly.
    pub nav_soft_drop_bps: u32,
    /// Drop above this (bps) is rejected; only the guardian can accept it.
    pub nav_hard_drop_bps: u32,
    /// Smallest deposit, USDC units.
    pub min_deposit: i128,
    /// Virtual share offset 10^3 in `shares = assets * (supply + offset) / (assets_total + 1)`.
    pub virtual_shares: i128,
    /// Shares locked forever in the vault on the first deposit.
    pub dead_shares: i128,
}

pub const CONFIG: Config = Config {
    scale: SCALE,
    buffer_target_bps: 800,
    rebalance_band_bps: 200,
    min_rebalance: SCALE / 100, // 0.01 USDC
    exit_fee_bps: 10,
    daily_cap_bps: 200,
    user_cap_divisor: 4,
    nav_max_staleness: 36 * 3_600,
    nav_max_increase_bps_per_day: 5,
    nav_min: 9 * SCALE / 10,  // 0.90
    nav_max: 15 * SCALE / 10, // 1.50
    nav_soft_drop_bps: 50,
    nav_hard_drop_bps: 500,
    min_deposit: SCALE, // 1 USDC
    virtual_shares: 1_000,
    dead_shares: 1_000,
};

// Ledger TTL (about 5 s per ledger).
pub const LEDGERS_PER_DAY: u32 = 17_280;
pub const TTL_THRESHOLD: u32 = 7 * LEDGERS_PER_DAY;
pub const TTL_EXTEND_TO: u32 = 30 * LEDGERS_PER_DAY;
