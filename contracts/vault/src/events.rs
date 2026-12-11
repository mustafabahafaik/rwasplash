use crate::storage::{Mode, NavRejectReason};
use soroban_sdk::{contractevent, Address};

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Deposit {
    #[topic]
    pub user: Address,
    pub usdc: i128,
    pub shares: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WithdrawInstant {
    #[topic]
    pub user: Address,
    pub shares: i128,
    pub usdc: i128,
    pub fee: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct NavSynced {
    pub previous: i128,
    pub nav: i128,
    pub as_of: u64,
    /// true when the guardian force-accepted a hard drop.
    pub forced: bool,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct NavRejected {
    pub proposed: i128,
    pub current: i128,
    pub reason: NavRejectReason,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ModeChanged {
    pub mode: Mode,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Rebalanced {
    /// USDC sent to the issuer (subscribe), 0 if none.
    pub usdc_in: i128,
    /// USDC received from the issuer (redeem), 0 if none.
    pub usdc_out: i128,
    pub ustry_delta: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WithdrawRequested {
    #[topic]
    pub user: Address,
    pub id: u64,
    pub shares: i128,
    /// USDC value at request time (cap on the payout).
    pub usdc: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WithdrawSettled {
    #[topic]
    pub user: Address,
    pub id: u64,
    pub shares: i128,
    pub value_at_request: i128,
    pub value_at_settlement: i128,
    /// min(value_at_request, value_at_settlement), reserved for `claim`.
    pub payout: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WithdrawClaimed {
    #[topic]
    pub user: Address,
    pub id: u64,
    pub usdc: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Paused {
    pub by: Address,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Unpaused {
    pub by: Address,
}

/// Performance fee taken on an accepted NAV gain, minted as shares.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PerformanceFee {
    pub nav: i128,
    /// NAV the gain was measured from (max of previous NAV and high-water mark).
    pub base_nav: i128,
    pub gain_usdc: i128,
    pub fee_usdc: i128,
    pub treasury_shares: i128,
    pub reserve_shares: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EpochFunded {
    #[topic]
    pub sponsor: Address,
    pub id: u32,
    pub usdc: i128,
    pub sponsor_shares: i128,
    /// sponsor_shares + accumulated reserve (performance fees, forfeits).
    pub budget: i128,
    pub start: u64,
    pub end: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct EpochClosed {
    #[topic]
    pub sponsor: Address,
    pub id: u32,
    pub budget: i128,
    pub distributed: i128,
    /// Unspent shares returned to the sponsor.
    pub returned: i128,
    /// Unspent shares of the reserve part, kept for the next campaign.
    pub to_reserve: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RewardsClaimed {
    #[topic]
    pub user: Address,
    /// Accrued shares moved into vesting.
    pub shares: i128,
    /// Shares now vesting (unvested before + new).
    pub vesting: i128,
    pub vest_end: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RewardsReleased {
    #[topic]
    pub user: Address,
    pub shares: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RewardsForfeited {
    #[topic]
    pub user: Address,
    /// Unvested + unclaimed reward shares returned to the reserve.
    pub shares: i128,
    /// Principal shares that left the account and triggered it.
    pub principal_out: i128,
}

/// An outside account bought USTRY from the vault at NAV + spread.
#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct UstryBought {
    #[topic]
    pub buyer: Address,
    pub usdc_in: i128,
    pub ustry_out: i128,
    /// USDC per 1 USTRY, scale 1e7 (NAV + spread, rounded up).
    pub price: i128,
}
