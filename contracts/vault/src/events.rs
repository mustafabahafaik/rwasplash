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
