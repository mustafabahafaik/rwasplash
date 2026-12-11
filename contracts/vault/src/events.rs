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
