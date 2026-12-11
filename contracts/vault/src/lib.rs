#![no_std]
//! Savings vault: users deposit USDC and hold spUSD shares backed by a USDC
//! buffer plus tokenized T-bills (USTRY) valued at a bounded NAV.
//!
//! Design rules (see CLAUDE.md "Vault spec"):
//! - Internal accounting only (`Book`); token balances are never read, so
//!   donations cannot move the share price.
//! - Share value comes only from the last *accepted* NAV. `sync_nav` rejects
//!   out-of-band values, increases faster than 5 bps/day, and drops > 5 %.
//! - Rounding always favors the vault.
//! - Immutable: there is no upgrade entry point.
//!
//! Must items only. Queue, pause, fees, rewards and buy_ustry come later.

mod config;
mod errors;
mod events;
mod math;
mod oracle;
mod storage;

pub use config::{Config, CONFIG, DAY, SCALE, SHARE_DECIMALS};
pub use errors::VaultError;
pub use oracle::NavData;
pub use storage::{Book, Mode, NavRejectReason, SyncResult};

use events::{Deposit, ModeChanged, NavRejected, NavSynced, Rebalanced, WithdrawInstant};
use oracle::OracleClient;
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractimpl, contracttype, panic_with_error, token, vec, Address, Env, IntoVal,
    MuxedAddress, String, Symbol,
};
use stellar_tokens::fungible::{
    burnable::{emit_burn, FungibleBurnable},
    combinations::Compose,
    total_supply::{decrease_total_supply, total_supply, FungibleTotalSupply, TotalSupply},
    Base, FungibleToken,
};
use storage::{DayUsage, Roles, Tokens};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct NavInfo {
    /// Last accepted NAV (the only one used for share value).
    pub nav: i128,
    pub as_of: u64,
    /// Accepted NAV is younger than the staleness limit.
    pub fresh: bool,
    /// What the oracle currently publishes (may be a rejected value).
    pub oracle_nav: i128,
    pub oracle_as_of: u64,
    pub mode: Mode,
    /// Vault clock (oracle clock in demo builds).
    pub now: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BufferInfo {
    /// Liquid USDC available for instant exits.
    pub buffer: i128,
    pub target: i128,
    pub daily_cap: i128,
    pub used_today: i128,
    pub remaining_today: i128,
    pub user_cap: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct WithdrawPreview {
    /// USDC paid to the user (after fee).
    pub usdc: i128,
    pub fee: i128,
}

#[contract]
pub struct SavingsVault;

// ---------------------------------------------------------------- SEP-41 share

#[contractimpl(contracttrait)]
impl FungibleToken for SavingsVault {
    type ContractType = Compose<(TotalSupply,)>;
}

#[contractimpl(contracttrait)]
impl FungibleTotalSupply for SavingsVault {}

/// SEP-41 requires burn/burn_from. Burning shares only donates their value to
/// the other holders; it cannot take anything out of the vault.
#[contractimpl(contracttrait)]
impl FungibleBurnable for SavingsVault {}

// ---------------------------------------------------------------- vault

#[contractimpl]
impl SavingsVault {
    pub fn __constructor(
        e: Env,
        admin: Address,
        guardian: Address,
        treasury: Address,
        usdc: Address,
        ustry: Address,
        oracle: Address,
    ) {
        let o = OracleClient::new(&e, &oracle);
        if o.usdc() != usdc || o.ustry() != ustry {
            panic_with_error!(&e, VaultError::OracleMismatch);
        }
        let first = o.nav();
        if first.nav < CONFIG.nav_min || first.nav > CONFIG.nav_max {
            panic_with_error!(&e, VaultError::NavOutOfBand);
        }

        Base::set_metadata(
            &e,
            SHARE_DECIMALS,
            String::from_str(&e, "RWASplash Savings Share"),
            String::from_str(&e, "spUSD"),
        );
        storage::set_roles(
            &e,
            &Roles {
                admin,
                guardian,
                treasury,
            },
        );
        storage::set_tokens(
            &e,
            &Tokens {
                usdc,
                ustry,
                oracle,
            },
        );
        storage::set_nav(&e, &first);
        storage::set_mode(&e, Mode::Normal);
        storage::set_book(&e, &Book::default());
        storage::bump_instance(&e);
    }

    // ------------------------------------------------------------ views

    pub fn config() -> Config {
        CONFIG
    }

    /// usdc + ustry * nav / SCALE - reserved claims, from internal accounting.
    pub fn total_assets(e: Env) -> i128 {
        total_assets(&e)
    }

    pub fn accounting(e: Env) -> Book {
        storage::book(&e)
    }

    pub fn mode(e: Env) -> Mode {
        storage::mode(&e)
    }

    pub fn now(e: Env) -> u64 {
        now(&e)
    }

    pub fn nav_info(e: Env) -> NavInfo {
        let n = storage::nav(&e);
        let o = oracle(&e).nav();
        let t = now(&e);
        NavInfo {
            fresh: is_fresh(&n, t),
            nav: n.nav,
            as_of: n.as_of,
            oracle_nav: o.nav,
            oracle_as_of: o.as_of,
            mode: storage::mode(&e),
            now: t,
        }
    }

    pub fn buffer_info(e: Env) -> BufferInfo {
        let ta = total_assets(&e);
        let b = storage::book(&e);
        let cap = math::bps_floor(&e, ta, CONFIG.daily_cap_bps);
        let used = storage::daily_exit(&e, now(&e) / DAY).used;
        BufferInfo {
            buffer: math::sub(&e, b.usdc, b.reserved),
            target: math::bps_floor(&e, ta, CONFIG.buffer_target_bps),
            daily_cap: cap,
            used_today: used,
            remaining_today: if cap > used { cap - used } else { 0 },
            user_cap: cap / CONFIG.user_cap_divisor as i128,
        }
    }

    /// Instant-exit USDC this user can still take today (vault cap and user cap).
    pub fn user_remaining_today(e: Env, user: Address) -> i128 {
        let info = Self::buffer_info(e.clone());
        let used = storage::user_exit(&e, &user, now(&e) / DAY).used;
        let user_left = if info.user_cap > used {
            info.user_cap - used
        } else {
            0
        };
        user_left.min(info.remaining_today).min(info.buffer)
    }

    /// USDC value of `shares` at the accepted NAV (rounded down, no fee).
    pub fn value_of(e: Env, shares: i128) -> i128 {
        if shares < 0 {
            panic_with_error!(&e, VaultError::InvalidAmount);
        }
        math::assets_for_shares(&e, shares, total_supply(&e), total_assets(&e))
    }

    /// Shares a deposit of `usdc` would mint (upper bound: the real deposit
    /// also charges the dust lost when the buffer is invested).
    pub fn preview_deposit(e: Env, usdc: i128) -> i128 {
        if usdc < 0 {
            panic_with_error!(&e, VaultError::InvalidAmount);
        }
        let supply = total_supply(&e);
        let s = math::shares_for_assets(&e, usdc, supply, total_assets(&e));
        if supply == 0 {
            if s > CONFIG.dead_shares {
                s - CONFIG.dead_shares
            } else {
                0
            }
        } else {
            s
        }
    }

    pub fn preview_withdraw_instant(e: Env, shares: i128) -> WithdrawPreview {
        if shares < 0 {
            panic_with_error!(&e, VaultError::InvalidAmount);
        }
        instant_quote(&e, shares, total_assets(&e))
    }

    // ------------------------------------------------------------ NAV

    /// Permissionless. Pulls the oracle NAV and accepts it only if it passes
    /// every guard. A rejected NAV is not an error (the call succeeds so the
    /// `NavRejected` event is recorded); the last accepted NAV is kept.
    pub fn sync_nav(e: Env) -> SyncResult {
        storage::bump_instance(&e);
        let cur = storage::nav(&e);
        let proposed = oracle(&e).nav();
        if proposed.as_of <= cur.as_of {
            return SyncResult::Unchanged;
        }

        match check_nav(&e, &cur, &proposed, now(&e)) {
            Err(reason) => {
                NavRejected {
                    proposed: proposed.nav,
                    current: cur.nav,
                    reason,
                }
                .publish(&e);
                SyncResult::Rejected
            }
            Ok(soft_drop) => {
                accept_nav(&e, &cur, &proposed, false);
                if soft_drop {
                    set_mode(&e, Mode::ExitOnly);
                }
                SyncResult::Accepted
            }
        }
    }

    /// Guardian escape hatch for a real, large NAV drop (> hard-drop limit),
    /// which `sync_nav` refuses. Only drops can be forced, never increases,
    /// and the absolute band still applies. The vault goes ExitOnly.
    pub fn guardian_accept_nav(e: Env) {
        storage::roles(&e).guardian.require_auth();
        storage::bump_instance(&e);
        let cur = storage::nav(&e);
        let proposed = oracle(&e).nav();
        if proposed.as_of <= cur.as_of || proposed.as_of > now(&e) {
            panic_with_error!(&e, VaultError::NoNewNav);
        }
        if proposed.nav >= cur.nav {
            panic_with_error!(&e, VaultError::NotADrop);
        }
        if proposed.nav < CONFIG.nav_min || proposed.nav > CONFIG.nav_max {
            panic_with_error!(&e, VaultError::NavOutOfBand);
        }
        accept_nav(&e, &cur, &proposed, true);
        set_mode(&e, Mode::ExitOnly);
    }

    /// Admin re-opens deposits after an ExitOnly period.
    pub fn resume(e: Env) {
        storage::roles(&e).admin.require_auth();
        storage::bump_instance(&e);
        set_mode(&e, Mode::Normal);
    }

    // ------------------------------------------------------------ user actions

    /// Deposit USDC, receive spUSD. Shares are priced on the value the deposit
    /// actually added after the buffer is rebalanced, so the depositor (not the
    /// other holders) bears any rounding dust.
    pub fn deposit(e: Env, user: Address, usdc_amount: i128, min_shares: i128) -> i128 {
        user.require_auth();
        storage::bump_instance(&e);
        if storage::mode(&e) != Mode::Normal {
            panic_with_error!(&e, VaultError::ExitOnly);
        }
        require_fresh(&e);
        if usdc_amount < CONFIG.min_deposit {
            panic_with_error!(&e, VaultError::BelowMinDeposit);
        }

        let supply = total_supply(&e);
        let ta_before = total_assets(&e);

        let t = storage::tokens(&e);
        token::TokenClient::new(&e, &t.usdc).transfer(
            &user,
            e.current_contract_address(),
            &usdc_amount,
        );
        let mut b = storage::book(&e);
        b.usdc = math::add(&e, b.usdc, usdc_amount);
        storage::set_book(&e, &b);

        rebalance_internal(&e);

        let added = math::sub(&e, total_assets(&e), ta_before);
        if added <= 0 {
            panic_with_error!(&e, VaultError::ZeroOutput);
        }
        let mut shares = math::shares_for_assets(&e, added, supply, ta_before);
        if supply == 0 {
            if shares <= CONFIG.dead_shares {
                panic_with_error!(&e, VaultError::DepositTooSmall);
            }
            TotalSupply::mint(&e, &e.current_contract_address(), CONFIG.dead_shares);
            shares -= CONFIG.dead_shares;
        }
        if shares <= 0 {
            panic_with_error!(&e, VaultError::ZeroOutput);
        }
        if shares < min_shares {
            panic_with_error!(&e, VaultError::Slippage);
        }
        TotalSupply::mint(&e, &user, shares);

        Deposit {
            user,
            usdc: usdc_amount,
            shares,
        }
        .publish(&e);
        shares
    }

    /// Burn `shares` and receive USDC from the liquid buffer right away,
    /// minus a 10 bps fee that stays in the vault. Capped per day (vault-wide
    /// and per user). Allowed in ExitOnly mode; needs a fresh NAV.
    pub fn withdraw_instant(e: Env, user: Address, shares: i128, min_out: i128) -> i128 {
        user.require_auth();
        storage::bump_instance(&e);
        require_fresh(&e);
        if shares <= 0 {
            panic_with_error!(&e, VaultError::InvalidAmount);
        }

        let ta = total_assets(&e);
        let q = instant_quote(&e, shares, ta);
        if q.usdc <= 0 {
            panic_with_error!(&e, VaultError::ZeroOutput);
        }
        if q.usdc < min_out {
            panic_with_error!(&e, VaultError::Slippage);
        }

        let day = now(&e) / DAY;
        let cap = math::bps_floor(&e, ta, CONFIG.daily_cap_bps);
        let mut daily = storage::daily_exit(&e, day);
        daily.used = math::add(&e, daily.used, q.usdc);
        if daily.used > cap {
            panic_with_error!(&e, VaultError::DailyCapExceeded);
        }
        let mut mine: DayUsage = storage::user_exit(&e, &user, day);
        mine.used = math::add(&e, mine.used, q.usdc);
        if mine.used > cap / CONFIG.user_cap_divisor as i128 {
            panic_with_error!(&e, VaultError::UserCapExceeded);
        }

        let mut b = storage::book(&e);
        if q.usdc > math::sub(&e, b.usdc, b.reserved) {
            panic_with_error!(&e, VaultError::UseQueue);
        }

        // Effects, then the outgoing transfer.
        burn_shares(&e, &user, shares);
        b.usdc -= q.usdc;
        storage::set_book(&e, &b);
        storage::set_daily_exit(&e, &daily);
        storage::set_user_exit(&e, &user, &mine);

        let t = storage::tokens(&e);
        token::TokenClient::new(&e, &t.usdc).transfer(
            &e.current_contract_address(),
            &user,
            &q.usdc,
        );

        WithdrawInstant {
            user,
            shares,
            usdc: q.usdc,
            fee: q.fee,
        }
        .publish(&e);
        q.usdc
    }

    /// Permissionless. Moves the USDC buffer back toward its target by
    /// subscribing the excess into USTRY or redeeming USTRY to refill it.
    /// Does nothing while the oracle publishes a NAV other than the accepted
    /// one (never trade at a price the vault refused), when the NAV is stale,
    /// or when the buffer is inside the tolerance band.
    pub fn rebalance(e: Env) {
        storage::bump_instance(&e);
        rebalance_internal(&e);
    }
}

// ---------------------------------------------------------------- internals

fn oracle(e: &Env) -> OracleClient<'_> {
    OracleClient::new(e, &storage::tokens(e).oracle)
}

/// One clock for NAV staleness and rate limits (and later rewards/vesting).
#[cfg(feature = "demo")]
fn now(e: &Env) -> u64 {
    oracle(e).now()
}

#[cfg(not(feature = "demo"))]
fn now(e: &Env) -> u64 {
    e.ledger().timestamp()
}

fn total_assets(e: &Env) -> i128 {
    let b = storage::book(e);
    let n = storage::nav(e);
    let gross = math::add(e, b.usdc, math::ustry_value(e, b.ustry, n.nav));
    math::sub(e, gross, b.reserved)
}

fn is_fresh(n: &NavData, now: u64) -> bool {
    now.saturating_sub(n.as_of) <= CONFIG.nav_max_staleness
}

fn require_fresh(e: &Env) {
    if !is_fresh(&storage::nav(e), now(e)) {
        panic_with_error!(e, VaultError::StaleNav);
    }
}

/// Ok(true) = accepted soft drop (switch to ExitOnly), Ok(false) = accepted.
fn check_nav(e: &Env, cur: &NavData, p: &NavData, now: u64) -> Result<bool, NavRejectReason> {
    if p.as_of > now {
        return Err(NavRejectReason::FutureTimestamp);
    }
    if p.nav < CONFIG.nav_min || p.nav > CONFIG.nav_max {
        return Err(NavRejectReason::OutOfBand);
    }
    if p.nav > cur.nav {
        let allowed = math::max_nav_increase(e, cur.nav, p.as_of - cur.as_of);
        if p.nav - cur.nav > allowed {
            return Err(NavRejectReason::IncreaseTooFast);
        }
        return Ok(false);
    }
    let drop = cur.nav - p.nav;
    if math::exceeds_bps(e, drop, cur.nav, CONFIG.nav_hard_drop_bps) {
        return Err(NavRejectReason::DropTooLarge);
    }
    Ok(math::exceeds_bps(
        e,
        drop,
        cur.nav,
        CONFIG.nav_soft_drop_bps,
    ))
}

fn accept_nav(e: &Env, cur: &NavData, p: &NavData, forced: bool) {
    storage::set_nav(e, p);
    NavSynced {
        previous: cur.nav,
        nav: p.nav,
        as_of: p.as_of,
        forced,
    }
    .publish(e);
}

fn set_mode(e: &Env, m: Mode) {
    if storage::mode(e) != m {
        storage::set_mode(e, m);
        ModeChanged { mode: m }.publish(e);
    }
}

fn instant_quote(e: &Env, shares: i128, ta: i128) -> WithdrawPreview {
    let gross = math::assets_for_shares(e, shares, total_supply(e), ta);
    let fee = math::bps_ceil(e, gross, CONFIG.exit_fee_bps);
    WithdrawPreview {
        usdc: gross - fee,
        fee,
    }
}

/// Burn without a second `require_auth` (the caller already authorized the
/// vault call that burns its shares).
fn burn_shares(e: &Env, from: &Address, amount: i128) {
    Base::update(e, Some(from), None, amount);
    decrease_total_supply(e, amount);
    emit_burn(e, from, amount);
}

fn rebalance_internal(e: &Env) {
    let n = storage::nav(e);
    if !is_fresh(&n, now(e)) {
        return;
    }
    let o = oracle(e);
    if o.nav().nav != n.nav {
        return;
    }

    let ta = total_assets(e);
    let mut b = storage::book(e);
    let buffer = math::sub(e, b.usdc, b.reserved);
    let target = math::bps_floor(e, ta, CONFIG.buffer_target_bps);
    let band = math::bps_floor(e, ta, CONFIG.rebalance_band_bps);
    let t = storage::tokens(e);
    let me = e.current_contract_address();

    if buffer > math::add(e, target, band) && storage::mode(e) == Mode::Normal {
        // Excess USDC -> USTRY. Not in ExitOnly: never buy more while NAV falls.
        let x = buffer - target;
        if x < CONFIG.min_rebalance {
            return;
        }
        e.authorize_as_current_contract(vec![
            e,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: t.usdc.clone(),
                    fn_name: Symbol::new(e, "transfer"),
                    args: (me.clone(), t.oracle.clone(), x).into_val(e),
                },
                sub_invocations: vec![e],
            }),
        ]);
        let got = o.subscribe(&me, &x);
        b.usdc -= x;
        b.ustry = math::add(e, b.ustry, got);
        storage::set_book(e, &b);
        Rebalanced {
            usdc_in: x,
            usdc_out: 0,
            ustry_delta: got,
        }
        .publish(e);
    } else if math::add(e, buffer, band) < target && b.ustry > 0 {
        // Buffer too low -> redeem USTRY.
        let need = target - buffer;
        if need < CONFIG.min_rebalance {
            return;
        }
        let amount = math::ustry_for_value(e, need, n.nav).min(b.ustry);
        if amount <= 0 {
            return;
        }
        e.authorize_as_current_contract(vec![
            e,
            InvokerContractAuthEntry::Contract(SubContractInvocation {
                context: ContractContext {
                    contract: t.ustry.clone(),
                    fn_name: Symbol::new(e, "burn"),
                    args: (me.clone(), amount).into_val(e),
                },
                sub_invocations: vec![e],
            }),
        ]);
        let got = o.redeem(&me, &amount);
        b.ustry -= amount;
        b.usdc = math::add(e, b.usdc, got);
        storage::set_book(e, &b);
        Rebalanced {
            usdc_in: 0,
            usdc_out: got,
            ustry_delta: -amount,
        }
        .publish(e);
    }
}

mod test;
