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
    /// The guardian paused deposits and instant exits (the queue stays open).
    Paused = 16,
    /// A queued withdrawal must be worth at least `min_withdraw_request`.
    BelowMinWithdraw = 17,
    /// The address already has `max_open_requests` open queue requests.
    TooManyRequests = 18,
    RequestNotFound = 19,
    /// claim: the request has not been settled by `process_queue` yet.
    NotSettled = 20,
    /// claim: the request was already paid out.
    AlreadyClaimed = 21,
    /// fund_epoch: a reward campaign is still running.
    EpochActive = 22,
    /// close_epoch: the campaign has not reached its end time.
    EpochNotEnded = 23,
    /// close_epoch: there is no open campaign.
    NoEpoch = 24,
    /// fund_epoch: duration outside `min_epoch_secs..=max_epoch_secs`.
    InvalidDuration = 25,
    /// buy_ustry: below `min_buy`.
    BelowMinBuy = 26,
    /// buy_ustry: the purchase would exceed today's buy cap.
    BuyCapExceeded = 27,
    /// buy_ustry: the vault holds less USTRY than the purchase needs.
    InsufficientUstry = 28,
    /// No longer returned: buy_ustry stops with `NavPending` on any NAV the
    /// vault has not accepted. The code stays so the numbers do not shift.
    OracleAbovePrice = 29,
    /// deposit, withdraw_instant, buy_ustry, fund_epoch: after syncing, the
    /// oracle still publishes a NAV other than the accepted one (rejected by
    /// the guards, or waiting for the guardian). Nothing trades until they agree.
    NavPending = 30,
}
