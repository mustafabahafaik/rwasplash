#![no_std]
//! MockEtherfuse: a testnet stand-in for Etherfuse's USTRY issuance.
//!
//! - Publishes the USTRY NAV (USDC per 1 USTRY, scaled by `NAV_SCALE`).
//! - `subscribe`: takes USDC, mints USTRY at NAV (USTRY is a Stellar Asset
//!   Contract whose admin has been set to this contract).
//! - `redeem`: burns USTRY, pays USDC at NAV from this contract's reserve.
//! - `now`: the single clock shared with the vault. Outside demo builds it is
//!   plain ledger time; demo builds can move it forward with `demo_advance`.
//!
//! Differences from the real issuer (documented in the README):
//! - No KYC. The real Etherfuse requires customer verification.
//! - The NAV this contract accepts is deliberately UNBOUNDED: any positive NAV
//!   the updater posts is stored. Bounding NAV jumps is the vault's job, and the
//!   demo's attack scene shows the vault rejecting a NAV this mock accepted.

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, panic_with_error, token, Address, Env,
};

/// 7 decimals, like every Stellar classic asset. 1.0000000 == 10_000_000.
pub const NAV_SCALE: i128 = 10_000_000;
pub const DAY: u64 = 86_400;

// ~5 s ledgers -> ~17_280 ledgers per day.
const LEDGERS_PER_DAY: u32 = 17_280;
const TTL_THRESHOLD: u32 = 7 * LEDGERS_PER_DAY;
const TTL_EXTEND_TO: u32 = 30 * LEDGERS_PER_DAY;

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Admin,
    NavUpdater,
    Usdc,
    Ustry,
    Nav,
    ClockOffset,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct NavData {
    /// USDC per 1 USTRY, scaled by NAV_SCALE (1.07 == 10_700_000).
    pub nav: i128,
    /// Clock time (see `now`) at which this NAV was published.
    pub as_of: u64,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum Error {
    InvalidAmount = 1,
    InvalidNav = 2,
    BadTimestamp = 3,
    ZeroOutput = 4,
    InsufficientReserve = 5,
    MathOverflow = 6,
}

#[contract]
pub struct MockEtherfuse;

#[contractimpl]
impl MockEtherfuse {
    pub fn __constructor(
        env: Env,
        admin: Address,
        nav_updater: Address,
        usdc: Address,
        ustry: Address,
        initial_nav: i128,
    ) {
        if initial_nav <= 0 {
            panic_with_error!(&env, Error::InvalidNav);
        }
        let s = env.storage().instance();
        s.set(&DataKey::Admin, &admin);
        s.set(&DataKey::NavUpdater, &nav_updater);
        s.set(&DataKey::Usdc, &usdc);
        s.set(&DataKey::Ustry, &ustry);
        s.set(&DataKey::ClockOffset, &0u64);
        s.set(
            &DataKey::Nav,
            &NavData {
                nav: initial_nav,
                as_of: env.ledger().timestamp(),
            },
        );
        bump(&env);
    }

    // ---------- read-only ----------

    /// Current NAV and the time it was published.
    pub fn nav(env: Env) -> NavData {
        read_nav(&env)
    }

    /// Shared clock: ledger time + demo offset (offset is always 0 outside demo builds).
    pub fn now(env: Env) -> u64 {
        now(&env)
    }

    pub fn usdc(env: Env) -> Address {
        get_addr(&env, DataKey::Usdc)
    }

    pub fn ustry(env: Env) -> Address {
        get_addr(&env, DataKey::Ustry)
    }

    /// USTRY you would receive for `usdc_amount` at the current NAV (rounded down).
    pub fn preview_subscribe(env: Env, usdc_amount: i128) -> i128 {
        mul_div_floor(&env, usdc_amount, NAV_SCALE, read_nav(&env).nav)
    }

    /// USDC you would receive for `ustry_amount` at the current NAV (rounded down).
    pub fn preview_redeem(env: Env, ustry_amount: i128) -> i128 {
        mul_div_floor(&env, ustry_amount, read_nav(&env).nav, NAV_SCALE)
    }

    // ---------- NAV updater ----------

    /// Publish a new NAV. `as_of` must be newer than the last one and not in the future.
    /// No bounds on the value: see the module docs.
    pub fn set_nav(env: Env, nav: i128, as_of: u64) {
        let updater = get_addr(&env, DataKey::NavUpdater);
        updater.require_auth();
        write_nav(&env, nav, as_of);
    }

    // ---------- users ----------

    /// Pay `usdc_amount` USDC, receive USTRY at NAV. Returns USTRY minted.
    pub fn subscribe(env: Env, user: Address, usdc_amount: i128) -> i128 {
        user.require_auth();
        if usdc_amount <= 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }
        bump(&env);

        let out = mul_div_floor(&env, usdc_amount, NAV_SCALE, read_nav(&env).nav);
        if out <= 0 {
            panic_with_error!(&env, Error::ZeroOutput);
        }

        let me = env.current_contract_address();
        token::TokenClient::new(&env, &get_addr(&env, DataKey::Usdc)).transfer(
            &user,
            &me,
            &usdc_amount,
        );
        token::StellarAssetClient::new(&env, &get_addr(&env, DataKey::Ustry)).mint(&user, &out);
        out
    }

    /// Burn `ustry_amount` USTRY, receive USDC at NAV. Returns USDC paid.
    pub fn redeem(env: Env, user: Address, ustry_amount: i128) -> i128 {
        user.require_auth();
        if ustry_amount <= 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }
        bump(&env);

        let out = mul_div_floor(&env, ustry_amount, read_nav(&env).nav, NAV_SCALE);
        if out <= 0 {
            panic_with_error!(&env, Error::ZeroOutput);
        }

        let me = env.current_contract_address();
        let usdc = token::TokenClient::new(&env, &get_addr(&env, DataKey::Usdc));
        if usdc.balance(&me) < out {
            panic_with_error!(&env, Error::InsufficientReserve);
        }

        // State first, then outgoing transfer.
        token::TokenClient::new(&env, &get_addr(&env, DataKey::Ustry)).burn(&user, &ustry_amount);
        usdc.transfer(&me, &user, &out);
        out
    }
}

/// Demo-only entry points. Compiled only with `--features demo`.
#[cfg(feature = "demo")]
#[contractimpl]
impl MockEtherfuse {
    /// Moves the shared clock forward `days` and accrues NAV at `apr_bps`
    /// (simple interest for the period) in one call. Powers the "+7 / +30 days" buttons.
    pub fn demo_advance(env: Env, days: u32, apr_bps: u32) -> NavData {
        let admin = get_addr(&env, DataKey::Admin);
        admin.require_auth();
        if days == 0 {
            panic_with_error!(&env, Error::InvalidAmount);
        }

        let offset: u64 = env
            .storage()
            .instance()
            .get(&DataKey::ClockOffset)
            .unwrap_or(0);
        env.storage()
            .instance()
            .set(&DataKey::ClockOffset, &(offset + days as u64 * DAY));

        let old = read_nav(&env);
        let growth = mul_div_floor(&env, old.nav, apr_bps as i128 * days as i128, 10_000 * 365);
        write_nav(&env, old.nav + growth, now(&env));
        read_nav(&env)
    }
}

// ---------- internals ----------

fn bump(env: &Env) {
    env.storage()
        .instance()
        .extend_ttl(TTL_THRESHOLD, TTL_EXTEND_TO);
}

fn get_addr(env: &Env, key: DataKey) -> Address {
    // Cannot fail: Admin, NavUpdater, Usdc and Ustry are written by the constructor.
    env.storage().instance().get(&key).unwrap()
}

fn read_nav(env: &Env) -> NavData {
    // Cannot fail: the constructor writes the first NAV.
    env.storage().instance().get(&DataKey::Nav).unwrap()
}

fn now(env: &Env) -> u64 {
    let offset: u64 = env
        .storage()
        .instance()
        .get(&DataKey::ClockOffset)
        .unwrap_or(0);
    env.ledger().timestamp() + offset
}

fn write_nav(env: &Env, nav: i128, as_of: u64) {
    if nav <= 0 {
        panic_with_error!(env, Error::InvalidNav);
    }
    let old = read_nav(env);
    if as_of <= old.as_of || as_of > now(env) {
        panic_with_error!(env, Error::BadTimestamp);
    }
    env.storage()
        .instance()
        .set(&DataKey::Nav, &NavData { nav, as_of });
    bump(env);
}

/// floor(a * b / d) with overflow checks. Rounds against the caller.
fn mul_div_floor(env: &Env, a: i128, b: i128, d: i128) -> i128 {
    if a < 0 || b < 0 || d <= 0 {
        panic_with_error!(env, Error::MathOverflow);
    }
    match a.checked_mul(b) {
        Some(x) => x / d,
        None => panic_with_error!(env, Error::MathOverflow),
    }
}

mod test;
