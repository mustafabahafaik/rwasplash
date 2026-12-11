//! Every tunable number of the vault, in one place (CLAUDE.md "Constants").
//! Returned as-is by `SavingsVault::config()` so the UI never hardcodes them.

use soroban_sdk::contracttype;

/// 1.0 with 7 decimals: NAV scale and asset unit (USDC, USTRY). spUSD has
/// `SHARE_DECIMALS` decimals.
pub const SCALE: i128 = 10_000_000;
pub const BPS: i128 = 10_000;
pub const DAY: u64 = 86_400;

/// Virtual share offset (10^3), see `Config::virtual_shares`.
const VIRTUAL_SHARES: i128 = 1_000;

/// Share token decimals = asset decimals + virtual offset decimals (7 + 3 = 10),
/// the OpenZeppelin ERC-4626 convention. With the 10^3 virtual offset one USDC
/// mints ~10^3 times more share units than USDC units, so 10 decimals make
/// 100 USDC show as ~100 spUSD.
pub const SHARE_DECIMALS: u32 = SCALE.ilog10() + VIRTUAL_SHARES.ilog10();

// Both must be exact powers of ten for SHARE_DECIMALS to be meaningful.
const _: () = assert!(
    10_i128.pow(SCALE.ilog10()) == SCALE && 10_i128.pow(VIRTUAL_SHARES.ilog10()) == VIRTUAL_SHARES
);

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    /// NAV and asset (USDC / USTRY) decimals scale.
    pub scale: i128,
    /// spUSD decimals: asset decimals + virtual offset decimals.
    pub share_decimals: u32,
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
    /// Smallest queued withdrawal (USDC value at request time).
    pub min_withdraw_request: i128,
    /// Open queue requests (pending or settled, not yet claimed) per address.
    pub max_open_requests: u32,
    /// Performance fee on accepted NAV gains above the high-water mark.
    pub perf_fee_bps: u32,
    /// Part of the performance fee minted to the treasury; the rest goes to
    /// the vault-held reward reserve (5 % + 5 % of the gain).
    pub perf_fee_treasury_bps: u32,
    /// Linear vesting of claimed rewards.
    pub reward_vesting_secs: u64,
    pub min_epoch_secs: u64,
    pub max_epoch_secs: u64,
    /// buy_ustry price = NAV + this spread (bps). The spread stays in the vault.
    pub buy_spread_bps: u32,
    /// USDC that buy_ustry accepts per clock day, bps of total assets.
    /// A separate counter from the instant-exit cap.
    pub buy_daily_cap_bps: u32,
    /// Smallest buy_ustry purchase, USDC units.
    pub min_buy: i128,
}

pub const CONFIG: Config = Config {
    scale: SCALE,
    share_decimals: SHARE_DECIMALS,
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
    virtual_shares: VIRTUAL_SHARES,
    dead_shares: 1_000,
    min_withdraw_request: SCALE, // 1 USDC
    max_open_requests: 3,
    perf_fee_bps: 1_000,          // 10 % of the gain
    perf_fee_treasury_bps: 5_000, // half of it: 5 % treasury, 5 % reward reserve
    reward_vesting_secs: 90 * DAY,
    min_epoch_secs: 3_600,
    max_epoch_secs: 365 * DAY,
    buy_spread_bps: 15,
    buy_daily_cap_bps: 200,
    min_buy: SCALE, // 1 USDC
};

/// Fixed-point scale of the reward-per-share accumulator.
pub const REWARD_PRECISION: i128 = 1_000_000_000_000_000_000;

// Ledger TTL (about 5 s per ledger).
pub const LEDGERS_PER_DAY: u32 = 17_280;
pub const TTL_THRESHOLD: u32 = 7 * LEDGERS_PER_DAY;
pub const TTL_EXTEND_TO: u32 = 30 * LEDGERS_PER_DAY;
