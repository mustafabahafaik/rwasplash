//! Storage layout. Config and vault-wide state live in instance storage;
//! per-user data in persistent storage. TTLs are extended on access.
//!
//! Key names must not collide with OpenZeppelin's (`Meta`, `Balance`,
//! `Allowance`, `TotalSupply`), which share the same storage.

use crate::config::{TTL_EXTEND_TO, TTL_THRESHOLD};
use crate::oracle::NavData;
use soroban_sdk::{contracttype, Address, Env};

#[contracttype]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum Mode {
    Normal,
    /// NAV dropped: deposits (and later buy_ustry) are blocked, exits stay open.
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
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct Book {
    pub usdc: i128,
    pub ustry: i128,
    /// USDC owed to settled withdrawal-queue claims (queue is a Should item; 0 for now).
    pub reserved: i128,
}

/// Amount used in one clock day (`day = now / 86_400`).
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct DayUsage {
    pub day: u64,
    pub used: i128,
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
}

pub fn bump_instance(e: &Env) {
    e.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn get<T: soroban_sdk::TryFromVal<Env, soroban_sdk::Val>>(e: &Env, k: Key) -> T {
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
