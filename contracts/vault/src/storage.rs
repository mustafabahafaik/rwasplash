//! Storage layout. Config and vault-wide state live in instance storage;
//! per-user data in persistent storage. TTLs are extended on access.
//!
//! Key names must not collide with OpenZeppelin's (`Meta`, `Balance`,
//! `Allowance`, `TotalSupply`), which share the same storage.

use crate::config::{TTL_EXTEND_TO, TTL_THRESHOLD};
use crate::oracle::NavData;
use soroban_sdk::{contracttype, Address, Env, Vec};

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Mode {
    Normal,
    /// NAV dropped: deposits, fund_epoch and buy_ustry are blocked, exits stay open.
    ExitOnly,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum NavRejectReason {
    OutOfBand,
    IncreaseTooFast,
    DropTooLarge,
    FutureTimestamp,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum SyncResult {
    Accepted,
    /// Oracle has nothing newer than the last accepted NAV.
    Unchanged,
    Rejected,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Roles {
    pub admin: Address,
    pub guardian: Address,
    pub treasury: Address,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Tokens {
    pub usdc: Address,
    pub ustry: Address,
    pub oracle: Address,
}

/// Internal accounting. Never derived from token balances.
/// total_assets = usdc + ustry * nav - reserved - pending.
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Book {
    pub usdc: i128,
    pub ustry: i128,
    /// USDC set aside for settled, not yet claimed queue requests. Always
    /// held as USDC: invariant `usdc >= reserved`.
    pub reserved: i128,
    /// Value at request time of queue requests not yet settled. Not
    /// necessarily held as USDC (process_queue redeems USTRY when needed).
    pub pending: i128,
}

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum RequestStatus {
    Pending,
    Settled,
    Claimed,
}

/// One queued withdrawal, stored under its own persistent key.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WithdrawRequest {
    pub id: u64,
    pub owner: Address,
    /// spUSD held in escrow by the vault until settlement (then burned).
    pub shares: i128,
    /// USDC value of `shares` when requested (cap on the payout).
    pub value_at_request: i128,
    pub requested_at: u64,
    pub status: RequestStatus,
    /// min(value at request, value at settlement); 0 until settled.
    pub payout: i128,
    pub settled_at: u64,
}

/// FIFO queue cursor. Ids `head..next_id` are pending, in order.
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct QueueState {
    pub next_id: u64,
    pub head: u64,
    /// Shares held in escrow for pending requests (excluded from the share price supply).
    pub escrowed: i128,
}

/// Amount used in one clock day (`day = now / 86_400`).
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct DayUsage {
    pub day: u64,
    pub used: i128,
}

/// buy_ustry usage counters (the on-chain "usage" metric).
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct UsageStats {
    /// Number of buy_ustry calls.
    pub buys: u64,
    /// Total USDC paid in.
    pub usdc_volume: i128,
    /// Total USTRY sent out.
    pub ustry_volume: i128,
    /// Distinct buyer addresses.
    pub unique_buyers: u64,
}

#[contracttype]
#[derive(Clone)]
enum Key {
    Roles,
    Tokens,
    AcceptedNav,
    VaultMode,
    Book,
    DailyExit,
    UserExit(Address),
    Paused,
    Queue,
    Request(u64),
    /// Open (pending or settled, unclaimed) request ids of one address.
    UserRequests(Address),
    /// buy_ustry: today's USDC volume (separate from the instant-exit cap).
    DailyBuy,
    Usage,
    /// buy_ustry: purchases by one address (its presence marks a distinct buyer).
    Buyer(Address),
}

pub fn bump_instance(e: &Env) {
    e.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn get<T: soroban_sdk::TryFromVal<Env, soroban_sdk::Val>>(e: &Env, k: Key) -> T {
    // Cannot fail: only called for Roles, Tokens, AcceptedNav, VaultMode and Book,
    // which the constructor writes, and instance storage lives as long as the contract.
    e.storage().instance().get(&k).unwrap()
}

pub fn roles(e: &Env) -> Roles {
    get(e, Key::Roles)
}
pub fn set_roles(e: &Env, r: &Roles) {
    e.storage().instance().set(&Key::Roles, r);
}

pub fn tokens(e: &Env) -> Tokens {
    get(e, Key::Tokens)
}
pub fn set_tokens(e: &Env, t: &Tokens) {
    e.storage().instance().set(&Key::Tokens, t);
}

pub fn nav(e: &Env) -> NavData {
    get(e, Key::AcceptedNav)
}
pub fn set_nav(e: &Env, n: &NavData) {
    e.storage().instance().set(&Key::AcceptedNav, n);
}

pub fn mode(e: &Env) -> Mode {
    get(e, Key::VaultMode)
}
pub fn set_mode(e: &Env, m: Mode) {
    e.storage().instance().set(&Key::VaultMode, &m);
}

pub fn book(e: &Env) -> Book {
    get(e, Key::Book)
}
pub fn set_book(e: &Env, b: &Book) {
    e.storage().instance().set(&Key::Book, b);
}

/// Today's vault-wide instant-exit usage (resets when the day changes).
pub fn daily_exit(e: &Env, day: u64) -> DayUsage {
    let u: DayUsage = e
        .storage()
        .instance()
        .get(&Key::DailyExit)
        .unwrap_or_default();
    if u.day == day {
        u
    } else {
        DayUsage { day, used: 0 }
    }
}
pub fn set_daily_exit(e: &Env, u: &DayUsage) {
    e.storage().instance().set(&Key::DailyExit, u);
}

/// Today's instant-exit usage of one user (resets when the day changes).
pub fn user_exit(e: &Env, user: &Address, day: u64) -> DayUsage {
    let key = Key::UserExit(user.clone());
    let u: Option<DayUsage> = e.storage().persistent().get(&key);
    match u {
        Some(u) if u.day == day => {
            e.storage()
                .persistent()
                .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
            u
        }
        _ => DayUsage { day, used: 0 },
    }
}
pub fn set_user_exit(e: &Env, user: &Address, u: &DayUsage) {
    let key = Key::UserExit(user.clone());
    e.storage().persistent().set(&key, u);
    e.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

// ---------------------------------------------------------------- pause

pub fn paused(e: &Env) -> bool {
    e.storage().instance().get(&Key::Paused).unwrap_or(false)
}
pub fn set_paused(e: &Env, p: bool) {
    e.storage().instance().set(&Key::Paused, &p);
}

// ---------------------------------------------------------------- queue

pub fn queue(e: &Env) -> QueueState {
    e.storage().instance().get(&Key::Queue).unwrap_or_default()
}
pub fn set_queue(e: &Env, q: &QueueState) {
    e.storage().instance().set(&Key::Queue, q);
}

fn bump_persistent(e: &Env, key: &Key) {
    e.storage()
        .persistent()
        .extend_ttl(key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

pub fn request(e: &Env, id: u64) -> Option<WithdrawRequest> {
    let key = Key::Request(id);
    let r: Option<WithdrawRequest> = e.storage().persistent().get(&key);
    if r.is_some() {
        bump_persistent(e, &key);
    }
    r
}
pub fn set_request(e: &Env, r: &WithdrawRequest) {
    let key = Key::Request(r.id);
    e.storage().persistent().set(&key, r);
    bump_persistent(e, &key);
}

pub fn user_requests(e: &Env, user: &Address) -> Vec<u64> {
    let key = Key::UserRequests(user.clone());
    match e.storage().persistent().get::<Key, Vec<u64>>(&key) {
        Some(v) => {
            bump_persistent(e, &key);
            v
        }
        None => Vec::new(e),
    }
}
pub fn set_user_requests(e: &Env, user: &Address, ids: &Vec<u64>) {
    let key = Key::UserRequests(user.clone());
    if ids.is_empty() {
        e.storage().persistent().remove(&key);
    } else {
        e.storage().persistent().set(&key, ids);
        bump_persistent(e, &key);
    }
}

// ---------------------------------------------------------------- buy_ustry

/// Today's buy_ustry USDC volume (resets when the day changes).
pub fn daily_buy(e: &Env, day: u64) -> DayUsage {
    let u: DayUsage = e
        .storage()
        .instance()
        .get(&Key::DailyBuy)
        .unwrap_or_default();
    if u.day == day {
        u
    } else {
        DayUsage { day, used: 0 }
    }
}
pub fn set_daily_buy(e: &Env, u: &DayUsage) {
    e.storage().instance().set(&Key::DailyBuy, u);
}

pub fn usage(e: &Env) -> UsageStats {
    e.storage().instance().get(&Key::Usage).unwrap_or_default()
}
pub fn set_usage(e: &Env, u: &UsageStats) {
    e.storage().instance().set(&Key::Usage, u);
}

/// Counts one purchase by `buyer`; returns true if it is the buyer's first.
pub fn record_buyer(e: &Env, buyer: &Address) -> bool {
    let key = Key::Buyer(buyer.clone());
    let n: Option<u64> = e.storage().persistent().get(&key);
    e.storage().persistent().set(&key, &(n.unwrap_or(0) + 1));
    bump_persistent(e, &key);
    n.is_none()
}

pub fn buyer_count(e: &Env, buyer: &Address) -> u64 {
    let key = Key::Buyer(buyer.clone());
    let n: Option<u64> = e.storage().persistent().get(&key);
    if n.is_some() {
        bump_persistent(e, &key);
    }
    n.unwrap_or(0)
}
