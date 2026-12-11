use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum VaultError {
    MathOverflow = 1,
    InvalidAmount = 2,
    BelowMinDeposit = 3,
    /// Deposits are disabled while the vault is in ExitOnly mode.
    ExitOnly = 4,
    /// Last accepted NAV is older than the staleness limit.
    StaleNav = 5,
    /// Result is below the caller's `min_shares` / `min_out`.
    Slippage = 6,
    ZeroOutput = 7,
    /// The first deposit must be worth more than the dead shares.
    DepositTooSmall = 8,
    DailyCapExceeded = 9,
    UserCapExceeded = 10,
    /// The liquid buffer cannot pay this instant exit: use the withdrawal queue.
    UseQueue = 11,
    /// Oracle is not wired to the vault's USDC / USTRY.
    OracleMismatch = 12,
    /// Initial oracle NAV is outside the absolute band.
    NavOutOfBand = 13,
    /// guardian_accept_nav: the oracle has no newer NAV.
    NoNewNav = 14,
    /// guardian_accept_nav: only drops can be force-accepted.
    NotADrop = 15,
}
