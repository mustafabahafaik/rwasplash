//! Sponsor reward campaigns (TokenSplash logic, but balance x time instead of
//! trading volume) and the performance fee that refills the reward reserve.
//!
//! - Rewards are vault shares held by the vault (the reward reserve). A
//!   campaign (`Epoch`) streams `budget` shares linearly over its duration.
//! - Synthetix reward-per-share over USER shares only: total supply minus
//!   everything the vault holds (reserve, queue escrow, dead shares) minus
//!   the treasury. Splitting a balance over many accounts earns exactly the
//!   same, so sybil accounts gain nothing.
//! - Every balance change checkpoints the accounts involved first.
//! - Claimed rewards vest linearly over 90 days, one schedule per user.
//!   Principal leaving an account forfeits the same fraction of its
//!   unvested and unclaimed rewards back to the reserve.
//! - Clock: the vault's `now()`, so the demo's "+30 days" moves rewards.

use crate::config::{CONFIG, REWARD_PRECISION as PREC, TTL_EXTEND_TO, TTL_THRESHOLD};
use crate::errors::VaultError;
use crate::events::{EpochClosed, PerformanceFee, RewardsForfeited, RewardsReleased};
use crate::{math, storage};
use soroban_sdk::{contracttype, panic_with_error, Address, Env};
use stellar_tokens::fungible::{
    emit_transfer,
    total_supply::{total_supply, TotalSupply},
    Base,
};

#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct RewardState {
    /// Reward shares per user share, scaled by `REWARD_PRECISION`.
    pub rps: i128,
    /// Clock time `rps` was last advanced to.
    pub last_update: u64,
    /// Reward shares not in any campaign: performance fees, forfeits and the
    /// reserve part of unspent budgets. Becomes part of the next budget.
    pub free_reserve: i128,
    /// Highest NAV a performance fee was charged up to.
    pub fee_hwm: i128,
    pub next_epoch: u32,
    /// Cumulative campaign budgets.
    pub funded_total: i128,
    /// Cumulative shares released to users.
    pub released_total: i128,
    /// Cumulative shares forfeited back to the reserve.
    pub forfeited_total: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Epoch {
    pub id: u32,
    pub sponsor: Address,
    /// Shares minted for the sponsor's USDC.
    pub sponsor_shares: i128,
    /// sponsor_shares + the free reserve at funding time.
    pub budget: i128,
    pub start: u64,
    pub end: u64,
    /// Upper bound of what users have earned from this campaign so far.
    pub distributed: i128,
    pub closed: bool,
}

/// Per-user reward state. Vesting schedule: `vest_total` vests linearly from
/// `vest_start` to `vest_end`; `unlocked` is already vested but not released.
#[contracttype]
#[derive(Clone, Debug, Default, Eq, PartialEq)]
pub struct UserReward {
    pub rps_paid: i128,
    /// Earned, not yet moved into vesting.
    pub accrued: i128,
    pub unlocked: i128,
    pub vest_total: i128,
    /// Part of `vest_total` already released.
    pub vest_released: i128,
    pub vest_start: u64,
    pub vest_end: u64,
    pub released_total: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct RewardInfo {
    /// A campaign is running right now.
    pub active: bool,
    /// The latest campaign is closed (or there was none).
    pub closed: bool,
    pub epoch_id: u32,
    pub sponsor: Option<Address>,
    pub budget: i128,
    pub sponsor_shares: i128,
    pub distributed: i128,
    /// Budget streamed per day (shares).
    pub rate_per_day: i128,
    pub start: u64,
    pub end: u64,
    /// Free reserve: next campaign's extra budget.
    pub reserve: i128,
    /// All reward shares the vault holds (free reserve, running budget,
    /// accrued and vesting rewards).
    pub reserve_total: i128,
    /// Shares that earn rewards (user-held).
    pub user_supply: i128,
    pub reward_per_share: i128,
    pub funded_total: i128,
    pub released_total: i128,
    pub forfeited_total: i128,
    pub fee_hwm: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct UserRewards {
    /// Earned and not yet claimed into vesting (includes time since the
    /// last checkpoint).
    pub accrued: i128,
    /// Shares in the vesting schedule, not yet released.
    pub vesting: i128,
    /// Vested and releasable now.
    pub vested: i128,
    /// Still locked.
    pub unvested: i128,
    pub released: i128,
    pub vest_start: u64,
    pub vest_end: u64,
}

#[contracttype]
enum RKey {
    RewardState,
    Epoch,
    UserReward(Address),
}

// ---------------------------------------------------------------- storage

pub fn state(e: &Env) -> RewardState {
    e.storage()
        .instance()
        .get(&RKey::RewardState)
        .unwrap_or_default()
}
pub fn set_state(e: &Env, s: &RewardState) {
    e.storage().instance().set(&RKey::RewardState, s);
}
pub fn epoch(e: &Env) -> Option<Epoch> {
    e.storage().instance().get(&RKey::Epoch)
}
fn set_epoch(e: &Env, ep: &Epoch) {
    e.storage().instance().set(&RKey::Epoch, ep);
}
fn user(e: &Env, who: &Address) -> UserReward {
    let key = RKey::UserReward(who.clone());
    match e.storage().persistent().get(&key) {
        Some(u) => {
            e.storage()
                .persistent()
                .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
            u
        }
        None => UserReward::default(),
    }
}
fn set_user(e: &Env, who: &Address, u: &UserReward) {
    let key = RKey::UserReward(who.clone());
    e.storage().persistent().set(&key, u);
    e.storage()
        .persistent()
        .extend_ttl(&key, TTL_THRESHOLD, TTL_EXTEND_TO);
}

// ---------------------------------------------------------------- accounting

/// The vault itself (reserve, escrow, dead shares) and the treasury never earn.
pub fn is_excluded(e: &Env, who: &Address) -> bool {
    *who == e.current_contract_address() || *who == storage::roles(e).treasury
}

/// Shares that earn rewards.
pub fn user_supply(e: &Env) -> i128 {
    let vault = Base::balance(e, &e.current_contract_address());
    let treasury = Base::balance(e, &storage::roles(e).treasury);
    math::sub(e, math::sub(e, total_supply(e), vault), treasury)
}

/// Global state advanced to `now` (not saved).
fn advanced(e: &Env, now: u64) -> (RewardState, Option<Epoch>) {
    let mut st = state(e);
    let mut ep = epoch(e);
    if let Some(x) = ep.as_mut() {
        if !x.closed {
            let from = st.last_update.max(x.start);
            let to = now.min(x.end);
            // Read the supply (vault + treasury balance keys) even when no
            // time has passed: a transaction simulated in the same second as
            // the last update must still put those keys in its footprint,
            // because by execution the ledger clock has moved on.
            let u = user_supply(e);
            if to > from {
                if u > 0 {
                    let dur = (x.end - x.start) as i128;
                    let dt = (to - from) as i128;
                    // budget * dt / duration shares spread over u user shares.
                    let inc = math::mul_div_floor(
                        e,
                        x.budget,
                        math::mul(e, dt, PREC),
                        math::mul(e, dur, u),
                    );
                    if inc > 0 {
                        st.rps = math::add(e, st.rps, inc);
                        // Rounded up: always >= what the users can earn.
                        let d = math::mul_div_ceil(e, u, inc, PREC);
                        x.distributed = math::add(e, x.distributed, d).min(x.budget);
                    }
                }
                st.last_update = to;
            }
        }
    }
    (st, ep)
}

/// Advance and save the global state.
pub fn sync(e: &Env) -> RewardState {
    let (st, ep) = advanced(e, crate::now(e));
    set_state(e, &st);
    if let Some(x) = ep {
        set_epoch(e, &x);
    }
    st
}

fn earned(e: &Env, u: &UserReward, bal: i128, rps: i128) -> i128 {
    math::mul_div_floor(e, bal, math::sub(e, rps, u.rps_paid), PREC)
}

fn vested(e: &Env, u: &UserReward, now: u64) -> i128 {
    if u.vest_total == 0 || now <= u.vest_start {
        0
    } else if now >= u.vest_end {
        u.vest_total
    } else {
        math::mul_div_floor(
            e,
            u.vest_total,
            (now - u.vest_start) as i128,
            (u.vest_end - u.vest_start) as i128,
        )
    }
}

/// Must run before every balance change of `who` (with the old balance).
pub fn checkpoint(e: &Env, who: &Address) -> RewardState {
    let st = sync(e);
    if !is_excluded(e, who) {
        let mut u = user(e, who);
        let bal = Base::balance(e, who);
        u.accrued = math::add(e, u.accrued, earned(e, &u, bal, st.rps));
        u.rps_paid = st.rps;
        set_user(e, who, &u);
    }
    st
}

/// Principal (`shares`) is about to leave `who`: checkpoint, then forfeit
/// the same fraction of its unvested and unclaimed rewards to the reserve.
/// Rounded up (in the reserve's favor).
pub fn on_exit(e: &Env, who: &Address, shares: i128) {
    let mut st = checkpoint(e, who);
    if shares <= 0 || is_excluded(e, who) {
        return;
    }
    let bal = Base::balance(e, who);
    if bal <= 0 {
        return;
    }
    let out = shares.min(bal);
    let now = crate::now(e);
    let mut u = user(e, who);
    let v = vested(e, &u, now);
    let unvested = math::sub(e, u.vest_total, v);
    let fv = math::mul_div_ceil(e, unvested, out, bal).min(unvested);
    let fa = math::mul_div_ceil(e, u.accrued, out, bal).min(u.accrued);
    let lost = math::add(e, fv, fa);
    if lost == 0 {
        return;
    }
    if fv > 0 {
        // Restart the schedule at `now` with what is left: the vested part
        // stays releasable, the rest keeps vesting until the same end.
        u.unlocked = math::add(e, u.unlocked, math::sub(e, v, u.vest_released));
        u.vest_total = math::sub(e, unvested, fv);
        u.vest_released = 0;
        u.vest_start = now;
    }
    u.accrued = math::sub(e, u.accrued, fa);
    set_user(e, who, &u);

    st.free_reserve = math::add(e, st.free_reserve, lost);
    st.forfeited_total = math::add(e, st.forfeited_total, lost);
    set_state(e, &st);
    RewardsForfeited {
        user: who.clone(),
        shares: lost,
        principal_out: out,
    }
    .publish(e);
}

/// Move reward shares from the vault to `to` (already checkpointed).
fn pay_shares(e: &Env, to: &Address, amount: i128) {
    let me = e.current_contract_address();
    Base::update(e, Some(&me), Some(to), amount);
    emit_transfer(e, &me, to, None, amount);
}

fn release_internal(e: &Env, who: &Address, u: &mut UserReward, now: u64) -> i128 {
    let v = vested(e, u, now);
    let amount = math::add(e, u.unlocked, math::sub(e, v, u.vest_released));
    u.unlocked = 0;
    u.vest_released = v;
    if amount > 0 {
        u.released_total = math::add(e, u.released_total, amount);
        let mut st = state(e);
        st.released_total = math::add(e, st.released_total, amount);
        set_state(e, &st);
        pay_shares(e, who, amount);
        RewardsReleased {
            user: who.clone(),
            shares: amount,
        }
        .publish(e);
    }
    amount
}

/// Release what has vested, then restart one 90-day schedule from now with
/// the unvested rest plus the newly accrued rewards. Returns the shares
/// added to vesting.
pub fn claim(e: &Env, who: &Address) -> (i128, i128, u64) {
    checkpoint(e, who);
    let now = crate::now(e);
    let mut u = user(e, who);
    let v = vested(e, &u, now);
    let unvested = math::sub(e, u.vest_total, v);
    release_internal(e, who, &mut u, now);

    let added = u.accrued;
    if added > 0 {
        u.vest_total = math::add(e, unvested, added);
        u.vest_released = 0;
        u.vest_start = now;
        u.vest_end = now + CONFIG.reward_vesting_secs;
        u.accrued = 0;
    }
    set_user(e, who, &u);
    (
        added,
        math::sub(e, u.vest_total, u.vest_released),
        u.vest_end,
    )
}

pub fn release(e: &Env, who: &Address) -> i128 {
    checkpoint(e, who);
    let mut u = user(e, who);
    let amount = release_internal(e, who, &mut u, crate::now(e));
    set_user(e, who, &u);
    amount
}

// ---------------------------------------------------------------- campaigns

/// Start a campaign with `sponsor_shares` (already minted to the vault) plus
/// the whole free reserve. A finished, unclosed campaign is closed first.
pub fn start_epoch(e: &Env, sponsor: &Address, sponsor_shares: i128, duration: u64) -> Epoch {
    if let Some(prev) = epoch(e) {
        if !prev.closed {
            if crate::now(e) < prev.end {
                panic_with_error!(e, VaultError::EpochActive);
            }
            close(e);
        }
    }
    let mut st = sync(e);
    let now = crate::now(e);
    let budget = math::add(e, sponsor_shares, st.free_reserve);
    let ep = Epoch {
        id: st.next_epoch,
        sponsor: sponsor.clone(),
        sponsor_shares,
        budget,
        start: now,
        end: now + duration,
        distributed: 0,
        closed: false,
    };
    st.free_reserve = 0;
    st.next_epoch += 1;
    st.last_update = now;
    st.funded_total = math::add(e, st.funded_total, budget);
    set_state(e, &st);
    set_epoch(e, &ep);
    ep
}

/// Close the ended campaign: the sponsor's share of the unspent budget goes
/// back to the sponsor as shares, the reserve's share stays in the reserve.
pub fn close(e: &Env) -> EpochClosed {
    let mut ep = match epoch(e) {
        Some(x) if !x.closed => x,
        _ => panic_with_error!(e, VaultError::NoEpoch),
    };
    if crate::now(e) < ep.end {
        panic_with_error!(e, VaultError::EpochNotEnded);
    }
    sync(e);
    // Cannot fail: the epoch was read just above and sync() never removes it.
    ep = epoch(e).unwrap();
    let unspent = math::sub(e, ep.budget, ep.distributed).max(0);
    let returned = if ep.budget > 0 {
        math::mul_div_floor(e, unspent, ep.sponsor_shares, ep.budget)
    } else {
        0
    };
    let to_reserve = unspent - returned;
    ep.closed = true;
    set_epoch(e, &ep);

    let mut st = state(e);
    st.free_reserve = math::add(e, st.free_reserve, to_reserve);
    set_state(e, &st);
    if returned > 0 {
        checkpoint(e, &ep.sponsor);
        pay_shares(e, &ep.sponsor, returned);
    }
    EpochClosed {
        sponsor: ep.sponsor.clone(),
        id: ep.id,
        budget: ep.budget,
        distributed: ep.distributed,
        returned,
        to_reserve,
    }
}

// ---------------------------------------------------------------- performance fee

/// Called right after an accepted (not forced) NAV. Charges `perf_fee_bps`
/// of the gain above max(previous NAV, high-water mark), minted as shares
/// priced so that, after the mint, holders lose exactly the fee:
/// fee_shares = fee * (supply + V) / (total_assets - fee + 1).
pub fn take_performance_fee(e: &Env, prev_nav: i128, new_nav: i128) {
    let mut st = state(e);
    let base = prev_nav.max(st.fee_hwm);
    if new_nav <= base {
        return;
    }
    st.fee_hwm = new_nav;
    set_state(e, &st);

    let b = storage::book(e);
    let gain = math::sub(
        e,
        math::ustry_value(e, b.ustry, new_nav),
        math::ustry_value(e, b.ustry, base),
    );
    let fee = math::bps_floor(e, gain, CONFIG.perf_fee_bps);
    let supply = crate::active_supply(e);
    let ta = crate::total_assets(e);
    if fee <= 0 || supply <= 0 || ta <= fee {
        return;
    }
    let shares = math::mul_div_floor(
        e,
        fee,
        math::add(e, supply, CONFIG.virtual_shares),
        ta - fee + 1,
    );
    let to_treasury = math::bps_floor(e, shares, CONFIG.perf_fee_treasury_bps);
    let to_reserve = shares - to_treasury;
    if to_treasury > 0 {
        TotalSupply::mint(e, &storage::roles(e).treasury, to_treasury);
    }
    if to_reserve > 0 {
        TotalSupply::mint(e, &e.current_contract_address(), to_reserve);
        st.free_reserve = math::add(e, st.free_reserve, to_reserve);
        set_state(e, &st);
    }
    PerformanceFee {
        nav: new_nav,
        base_nav: base,
        gain_usdc: gain,
        fee_usdc: fee,
        treasury_shares: to_treasury,
        reserve_shares: to_reserve,
    }
    .publish(e);
}

// ---------------------------------------------------------------- views

pub fn info(e: &Env) -> RewardInfo {
    let now = crate::now(e);
    let (st, ep) = advanced(e, now);
    let vault_bal = Base::balance(e, &e.current_contract_address());
    let dead = if total_supply(e) > 0 {
        CONFIG.dead_shares
    } else {
        0
    };
    let reserve_total = (vault_bal - storage::queue(e).escrowed - dead).max(0);
    let mut r = RewardInfo {
        active: false,
        closed: true,
        epoch_id: 0,
        sponsor: None,
        budget: 0,
        sponsor_shares: 0,
        distributed: 0,
        rate_per_day: 0,
        start: 0,
        end: 0,
        reserve: st.free_reserve,
        reserve_total,
        user_supply: user_supply(e),
        reward_per_share: st.rps,
        funded_total: st.funded_total,
        released_total: st.released_total,
        forfeited_total: st.forfeited_total,
        fee_hwm: st.fee_hwm,
    };
    if let Some(x) = ep {
        r.active = !x.closed && now < x.end;
        r.closed = x.closed;
        r.epoch_id = x.id;
        r.sponsor = Some(x.sponsor);
        r.budget = x.budget;
        r.sponsor_shares = x.sponsor_shares;
        r.distributed = x.distributed;
        r.rate_per_day = math::mul_div_floor(
            e,
            x.budget,
            crate::config::DAY as i128,
            (x.end - x.start) as i128,
        );
        r.start = x.start;
        r.end = x.end;
    }
    r
}

pub fn user_view(e: &Env, who: &Address) -> UserRewards {
    let now = crate::now(e);
    let u = user(e, who);
    let accrued = if is_excluded(e, who) {
        0
    } else {
        let (st, _) = advanced(e, now);
        math::add(e, u.accrued, earned(e, &u, Base::balance(e, who), st.rps))
    };
    let v = vested(e, &u, now);
    UserRewards {
        accrued,
        vesting: math::add(e, u.unlocked, math::sub(e, u.vest_total, u.vest_released)),
        vested: math::add(e, u.unlocked, math::sub(e, v, u.vest_released)),
        unvested: math::sub(e, u.vest_total, v),
        released: u.released_total,
        vest_start: u.vest_start,
        vest_end: u.vest_end,
    }
}
