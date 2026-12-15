#![no_std]
//! Savings vault: users deposit USDC and hold spUSD shares backed by a USDC
//! buffer plus tokenized T-bills (USTRY) valued at a bounded NAV.
//!
//! Design rules (see CLAUDE.md "Vault spec"):
//! - Internal accounting only (`Book`); token balances are never read, so
//!   donations cannot move the share price.
//! - Share value comes only from the last *accepted* NAV. `sync_nav` rejects
//!   out-of-band values, increases faster than 5 bps/day, and drops > 5 %.
//! - Every user action that uses the NAV syncs it first. If the oracle still
//!   shows another NAV (refused, or waiting for the guardian), deposits,
//!   instant exits, buys and campaigns stop (`NavPending`), and the queue
//!   prices at the lower of the two, so nobody can act at an outdated price.
//! - Rounding always favors the vault.
//! - Immutable: there is no upgrade entry point.
//!
//! - Withdrawal queue: `request_withdraw` escrows shares and records their
//!   value; `process_queue` (permissionless) settles FIFO, redeeming USTRY
//!   when the buffer is short; `claim` pays the owner once. Payout =
//!   min(value at request, value at settlement).
//! - Guardian `pause` stops deposits and instant exits only. The queue
//!   (request / process / claim) can never be paused.
//!
//! - Performance fee: 10 % of accepted NAV gains above the high-water mark,
//!   minted as shares (5 % treasury, 5 % reward reserve).
//! - Sponsor reward campaigns with 90-day vesting, see `rewards.rs`.
//!
//! - `buy_ustry`: outside accounts buy USTRY from the vault at NAV + 15 bps
//!   (daily capped, own counter). The USDC goes to the buffer and the spread
//!   stays with the holders. There is no reverse direction: nobody can sell
//!   USTRY to the vault.

mod config;
mod errors;
mod events;
mod math;
mod oracle;
mod rewards;
mod storage;

pub use config::{Config, CONFIG, DAY, SCALE, SHARE_DECIMALS};
pub use errors::VaultError;
pub use oracle::NavData;
pub use rewards::{Epoch, RewardInfo, UserRewards};
pub use storage::{
    Book, Mode, NavRejectReason, QueueState, RequestStatus, SyncResult, UsageStats, WithdrawRequest,
};

use events::{
    Deposit, EpochFunded, ModeChanged, NavRejected, NavSynced, Paused, Rebalanced, RewardsClaimed,
    Unpaused, UstryBought, WithdrawClaimed, WithdrawInstant, WithdrawRequested, WithdrawSettled,
};
use oracle::OracleClient;
use soroban_sdk::{
    auth::{ContractContext, InvokerContractAuthEntry, SubContractInvocation},
    contract, contractimpl, contracttype, panic_with_error, token, vec, Address, Env, IntoVal,
    MuxedAddress, String, Symbol, Vec,
};
use stellar_tokens::fungible::{
    burnable::{emit_burn, FungibleBurnable},
    combinations::Compose,
    emit_transfer,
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

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct QueueInfo {
    /// Next id `process_queue` will settle.
    pub head: u64,
    /// Id the next request will get.
    pub next_id: u64,
    /// Requests waiting for settlement (`next_id - head`).
    pub pending_count: u64,
    /// Value at request time of the pending requests.
    pub pending_usdc: i128,
    /// USDC reserved for settled, unclaimed requests.
    pub reserved_usdc: i128,
    /// pending + reserved: both are excluded from `total_assets`.
    pub reserved_claims: i128,
    /// spUSD held in escrow for pending requests.
    pub escrowed_shares: i128,
    /// Liquid USDC not reserved (what instant exits and settlements draw on).
    pub buffer: i128,
    pub min_request: i128,
    pub max_open_per_user: u32,
    pub paused: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BuyInfo {
    /// USDC per 1 USTRY for buy_ustry (accepted NAV + spread, rounded up).
    pub price: i128,
    pub nav: i128,
    pub spread_bps: u32,
    /// USDC buy_ustry accepts per clock day (bps of total assets).
    pub daily_cap: i128,
    pub used_today: i128,
    pub remaining_today: i128,
    /// USTRY the vault holds (upper bound of a single purchase).
    pub ustry_available: i128,
    pub min_buy: i128,
    /// A purchase is possible right now: fresh NAV, Normal mode, not paused,
    /// oracle not above the price, cap and USTRY left.
    pub open: bool,
}

#[contract]
pub struct SavingsVault;

// ---------------------------------------------------------------- SEP-41 share

// Every share movement checkpoints rewards first. Shares leaving an account
// (transfer out, burn) forfeit the same fraction of its unvested rewards,
// exactly like a withdrawal, so moving shares cannot dodge the forfeit.
#[contractimpl(contracttrait)]
impl FungibleToken for SavingsVault {
    type ContractType = Compose<(TotalSupply,)>;

    fn transfer(e: &Env, from: Address, to: MuxedAddress, amount: i128) {
        share_move_hooks(e, &from, &to.address(), amount);
        Base::transfer(e, &from, &to, amount);
    }

    fn transfer_from(e: &Env, spender: Address, from: Address, to: Address, amount: i128) {
        share_move_hooks(e, &from, &to, amount);
        Base::transfer_from(e, &spender, &from, &to, amount);
    }
}

#[contractimpl(contracttrait)]
impl FungibleTotalSupply for SavingsVault {}

/// SEP-41 requires burn/burn_from. Burning shares only donates their value to
/// the other holders; it cannot take anything out of the vault.
#[contractimpl(contracttrait)]
impl FungibleBurnable for SavingsVault {
    fn burn(e: &Env, from: Address, amount: i128) {
        rewards::on_exit(e, &from, amount);
        TotalSupply::burn(e, &from, amount);
    }

    fn burn_from(e: &Env, spender: Address, from: Address, amount: i128) {
        rewards::on_exit(e, &from, amount);
        TotalSupply::burn_from(e, &spender, &from, amount);
    }
}

fn share_move_hooks(e: &Env, from: &Address, to: &Address, amount: i128) {
    if from == to {
        rewards::checkpoint(e, from);
        return;
    }
    rewards::on_exit(e, from, amount);
    rewards::checkpoint(e, to);
}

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
        rewards::set_state(
            &e,
            &rewards::RewardState {
                fee_hwm: first.nav,
                ..Default::default()
            },
        );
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
        math::assets_for_shares(&e, shares, active_supply(&e), total_assets(&e))
    }

    /// Shares a deposit of `usdc` would mint (upper bound: the real deposit
    /// also charges the dust lost when the buffer is invested).
    pub fn preview_deposit(e: Env, usdc: i128) -> i128 {
        if usdc < 0 {
            panic_with_error!(&e, VaultError::InvalidAmount);
        }
        let supply = active_supply(&e);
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
        sync_nav_internal(&e)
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
        sync_nav_internal(&e);
        require_not_paused(&e);
        if storage::mode(&e) != Mode::Normal {
            panic_with_error!(&e, VaultError::ExitOnly);
        }
        require_nav_settled(&e);
        require_fresh(&e);
        if usdc_amount < CONFIG.min_deposit {
            panic_with_error!(&e, VaultError::BelowMinDeposit);
        }

        rewards::checkpoint(&e, &user);
        let shares = deposit_usdc(&e, &user, usdc_amount, &user);
        if shares < min_shares {
            panic_with_error!(&e, VaultError::Slippage);
        }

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
        sync_nav_internal(&e);
        require_not_paused(&e);
        require_nav_settled(&e);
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
        rewards::on_exit(&e, &user, shares);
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

    // ------------------------------------------------------------ withdrawal queue
    // None of these check `paused`: the guardian can never block the queue.

    /// Queue a withdrawal of `shares`. The shares move into the vault's escrow
    /// (burned at settlement) and their current value is recorded as the cap
    /// on the payout. Price-neutral: the value leaves `total_assets` and the
    /// shares leave the price supply together. The NAV is synced first; while
    /// the oracle shows one the vault has not accepted, the lower one counts.
    pub fn request_withdraw(e: Env, user: Address, shares: i128) -> u64 {
        user.require_auth();
        storage::bump_instance(&e);
        sync_nav_internal(&e);
        if shares <= 0 {
            panic_with_error!(&e, VaultError::InvalidAmount);
        }
        let mut open = storage::user_requests(&e, &user);
        if open.len() >= CONFIG.max_open_requests {
            panic_with_error!(&e, VaultError::TooManyRequests);
        }
        let value = math::assets_for_shares(
            &e,
            shares,
            active_supply(&e),
            total_assets_at(&e, queue_nav(&e)),
        );
        if value < CONFIG.min_withdraw_request {
            panic_with_error!(&e, VaultError::BelowMinWithdraw);
        }

        // Escrow: plain share transfer user -> vault (the user already authorized).
        rewards::on_exit(&e, &user, shares);
        let me = e.current_contract_address();
        Base::update(&e, Some(&user), Some(&me), shares);
        emit_transfer(&e, &user, &me, None, shares);

        let mut q = storage::queue(&e);
        let id = q.next_id;
        q.next_id += 1;
        q.escrowed = math::add(&e, q.escrowed, shares);
        storage::set_queue(&e, &q);

        let mut b = storage::book(&e);
        b.pending = math::add(&e, b.pending, value);
        storage::set_book(&e, &b);

        storage::set_request(
            &e,
            &WithdrawRequest {
                id,
                owner: user.clone(),
                shares,
                value_at_request: value,
                requested_at: now(&e),
                status: RequestStatus::Pending,
                payout: 0,
                settled_at: 0,
            },
        );
        open.push_back(id);
        storage::set_user_requests(&e, &user, &open);

        WithdrawRequested {
            user,
            id,
            shares,
            usdc: value,
        }
        .publish(&e);
        id
    }

    /// Permissionless. Settles up to `max_items` pending requests in FIFO
    /// order. Payout = min(value at request, value at settlement), where the
    /// value at settlement prices the escrowed shares like every other share,
    /// at the lower of the accepted and the oracle NAV (after a sync).
    /// When the liquid buffer is short, USTRY is redeemed at the issuer (only
    /// while the oracle publishes the NAV the vault accepted). Stops at the
    /// first request it cannot pay, so the order is never skipped. Needs a
    /// fresh NAV (the payout is priced with it). Returns the number settled.
    pub fn process_queue(e: Env, max_items: u32) -> u32 {
        storage::bump_instance(&e);
        sync_nav_internal(&e);
        require_fresh(&e);
        let nav = storage::nav(&e).nav;
        let can_redeem = oracle(&e).nav().nav == nav;
        let low_nav = queue_nav(&e);
        let me = e.current_contract_address();
        let mut q = storage::queue(&e);
        let mut done: u32 = 0;

        while done < max_items && q.head < q.next_id {
            let mut r = match storage::request(&e, q.head) {
                Some(r) if r.status == RequestStatus::Pending => r,
                _ => {
                    q.head += 1;
                    continue;
                }
            };

            let value_now = math::assets_for_shares(
                &e,
                r.shares,
                total_supply(&e),
                unsettled_assets_at(&e, low_nav),
            );
            let mut payout = r.value_at_request.min(value_now);

            let mut b = storage::book(&e);
            let liquid = math::sub(&e, b.usdc, b.reserved);
            if payout > liquid {
                if !can_redeem || b.ustry <= 0 {
                    break;
                }
                let amount = math::ustry_for_value(&e, payout - liquid, nav).min(b.ustry);
                // Rounding lost in this redemption (book value floor vs the
                // issuer's floor, at most a stroop) is paid by the request
                // that needed it, never by the remaining holders.
                let before = unsettled_assets_at(&e, nav);
                redeem_ustry(&e, amount);
                let loss = (before - unsettled_assets_at(&e, nav)).max(0);
                payout = (payout - loss).max(0);
                b = storage::book(&e);
                if payout > math::sub(&e, b.usdc, b.reserved) {
                    break;
                }
            }

            burn_shares(&e, &me, r.shares);
            q.escrowed = math::sub(&e, q.escrowed, r.shares);
            q.head += 1;
            storage::set_queue(&e, &q);

            // The request's value leaves `pending`; the payout becomes a
            // USDC reservation; any difference stays with the other holders.
            b.pending = math::sub(&e, b.pending, r.value_at_request);
            b.reserved = math::add(&e, b.reserved, payout);
            storage::set_book(&e, &b);

            r.status = RequestStatus::Settled;
            r.payout = payout;
            r.settled_at = now(&e);
            storage::set_request(&e, &r);

            WithdrawSettled {
                user: r.owner.clone(),
                id: r.id,
                shares: r.shares,
                value_at_request: r.value_at_request,
                value_at_settlement: value_now,
                payout,
            }
            .publish(&e);
            done += 1;
        }
        storage::set_queue(&e, &q);
        done
    }

    /// Pays a settled request to its owner, once. Only the owner can claim.
    pub fn claim(e: Env, id: u64) -> i128 {
        storage::bump_instance(&e);
        let mut r = match storage::request(&e, id) {
            Some(r) => r,
            None => panic_with_error!(&e, VaultError::RequestNotFound),
        };
        r.owner.require_auth();
        match r.status {
            RequestStatus::Pending => panic_with_error!(&e, VaultError::NotSettled),
            RequestStatus::Claimed => panic_with_error!(&e, VaultError::AlreadyClaimed),
            RequestStatus::Settled => {}
        }

        // Effects, then the outgoing transfer.
        let mut b = storage::book(&e);
        b.usdc = math::sub(&e, b.usdc, r.payout);
        b.reserved = math::sub(&e, b.reserved, r.payout);
        storage::set_book(&e, &b);
        r.status = RequestStatus::Claimed;
        storage::set_request(&e, &r);

        let open = storage::user_requests(&e, &r.owner);
        let mut rest: Vec<u64> = Vec::new(&e);
        for x in open.iter() {
            if x != id {
                rest.push_back(x);
            }
        }
        storage::set_user_requests(&e, &r.owner, &rest);

        if r.payout > 0 {
            let t = storage::tokens(&e);
            token::TokenClient::new(&e, &t.usdc).transfer(
                &e.current_contract_address(),
                &r.owner,
                &r.payout,
            );
        }
        WithdrawClaimed {
            user: r.owner.clone(),
            id,
            usdc: r.payout,
        }
        .publish(&e);
        r.payout
    }

    pub fn queue_info(e: Env) -> QueueInfo {
        let q = storage::queue(&e);
        let b = storage::book(&e);
        QueueInfo {
            head: q.head,
            next_id: q.next_id,
            pending_count: q.next_id - q.head,
            pending_usdc: b.pending,
            reserved_usdc: b.reserved,
            reserved_claims: math::add(&e, b.pending, b.reserved),
            escrowed_shares: q.escrowed,
            buffer: math::sub(&e, b.usdc, b.reserved),
            min_request: CONFIG.min_withdraw_request,
            max_open_per_user: CONFIG.max_open_requests,
            paused: storage::paused(&e),
        }
    }

    /// Open requests of `user` (pending or settled, not yet claimed), oldest first.
    pub fn user_requests(e: Env, user: Address) -> Vec<WithdrawRequest> {
        let mut out = Vec::new(&e);
        for id in storage::user_requests(&e, &user).iter() {
            if let Some(r) = storage::request(&e, id) {
                out.push_back(r);
            }
        }
        out
    }

    pub fn withdraw_request(e: Env, id: u64) -> WithdrawRequest {
        match storage::request(&e, id) {
            Some(r) => r,
            None => panic_with_error!(&e, VaultError::RequestNotFound),
        }
    }

    // ------------------------------------------------------------ rewards

    /// Sponsor funds a reward campaign: `usdc_amount` is deposited and the
    /// shares go to the vault's reward reserve. Budget = those shares + the
    /// free reserve (accumulated performance fees and forfeits), streamed to
    /// user shares over `duration_secs`. One campaign at a time; an ended but
    /// unclosed one is closed first. Blocked like a deposit (pause, ExitOnly,
    /// stale NAV).
    pub fn fund_epoch(e: Env, sponsor: Address, usdc_amount: i128, duration_secs: u64) -> u32 {
        sponsor.require_auth();
        storage::bump_instance(&e);
        sync_nav_internal(&e);
        require_not_paused(&e);
        if storage::mode(&e) != Mode::Normal {
            panic_with_error!(&e, VaultError::ExitOnly);
        }
        require_nav_settled(&e);
        require_fresh(&e);
        if usdc_amount < CONFIG.min_deposit {
            panic_with_error!(&e, VaultError::BelowMinDeposit);
        }
        if !(CONFIG.min_epoch_secs..=CONFIG.max_epoch_secs).contains(&duration_secs) {
            panic_with_error!(&e, VaultError::InvalidDuration);
        }
        if let Some(prev) = rewards::epoch(&e) {
            if !prev.closed && now(&e) < prev.end {
                panic_with_error!(&e, VaultError::EpochActive);
            }
        }
        rewards::sync(&e);
        let me = e.current_contract_address();
        let shares = deposit_usdc(&e, &sponsor, usdc_amount, &me);
        let ep = rewards::start_epoch(&e, &sponsor, shares, duration_secs);
        EpochFunded {
            sponsor,
            id: ep.id,
            usdc: usdc_amount,
            sponsor_shares: shares,
            budget: ep.budget,
            start: ep.start,
            end: ep.end,
        }
        .publish(&e);
        ep.id
    }

    /// Permissionless, after the campaign end. Returns the sponsor's part of
    /// the unspent budget to the sponsor as shares; the reserve's part stays
    /// for the next campaign. Returns the shares sent to the sponsor.
    pub fn close_epoch(e: Env) -> i128 {
        storage::bump_instance(&e);
        let ev = rewards::close(&e);
        let returned = ev.returned;
        ev.publish(&e);
        returned
    }

    /// Move accrued rewards into the 90-day vesting schedule (after releasing
    /// what has already vested). Returns the shares added to vesting.
    pub fn claim_rewards(e: Env, user: Address) -> i128 {
        user.require_auth();
        storage::bump_instance(&e);
        let (added, vesting, vest_end) = rewards::claim(&e, &user);
        if added > 0 {
            RewardsClaimed {
                user,
                shares: added,
                vesting,
                vest_end,
            }
            .publish(&e);
        }
        added
    }

    /// Transfer vested reward shares from the reserve to the user.
    pub fn release(e: Env, user: Address) -> i128 {
        user.require_auth();
        storage::bump_instance(&e);
        rewards::release(&e, &user)
    }

    pub fn reward_info(e: Env) -> RewardInfo {
        rewards::info(&e)
    }

    pub fn user_rewards(e: Env, user: Address) -> UserRewards {
        rewards::user_view(&e, &user)
    }

    // ------------------------------------------------------------ buy_ustry

    /// An outside account buys USTRY from the vault at NAV + 15 bps.
    /// `usdc_amount` goes into the liquid buffer; USTRY leaves the vault. The
    /// spread stays with the share holders, so the share price never drops.
    /// Daily capped (2 % of total assets, a separate counter from instant
    /// exits). Blocked when paused, in ExitOnly, with a stale NAV, or while
    /// the oracle publishes a NAV the vault has not accepted. One direction
    /// only: there is no way to sell USTRY to the vault.
    pub fn buy_ustry(e: Env, buyer: Address, usdc_amount: i128, min_ustry_out: i128) -> i128 {
        buyer.require_auth();
        storage::bump_instance(&e);
        sync_nav_internal(&e);
        require_not_paused(&e);
        if storage::mode(&e) != Mode::Normal {
            panic_with_error!(&e, VaultError::ExitOnly);
        }
        require_nav_settled(&e);
        require_fresh(&e);
        if usdc_amount < CONFIG.min_buy {
            panic_with_error!(&e, VaultError::BelowMinBuy);
        }

        let nav = storage::nav(&e).nav;
        let price = math::buy_price(&e, nav, CONFIG.buy_spread_bps);
        let out = math::ustry_for_usdc_at_spread(&e, usdc_amount, nav, CONFIG.buy_spread_bps);
        if out <= 0 {
            panic_with_error!(&e, VaultError::ZeroOutput);
        }
        if out < min_ustry_out {
            panic_with_error!(&e, VaultError::Slippage);
        }

        let day = now(&e) / DAY;
        let cap = math::bps_floor(&e, total_assets(&e), CONFIG.buy_daily_cap_bps);
        let mut daily = storage::daily_buy(&e, day);
        daily.used = math::add(&e, daily.used, usdc_amount);
        if daily.used > cap {
            panic_with_error!(&e, VaultError::BuyCapExceeded);
        }

        let mut b = storage::book(&e);
        if out > b.ustry {
            panic_with_error!(&e, VaultError::InsufficientUstry);
        }

        // Pull the buyer's USDC first, then book, then pay out USTRY.
        let t = storage::tokens(&e);
        let me = e.current_contract_address();
        token::TokenClient::new(&e, &t.usdc).transfer(&buyer, &me, &usdc_amount);
        b.usdc = math::add(&e, b.usdc, usdc_amount);
        b.ustry = math::sub(&e, b.ustry, out);
        storage::set_book(&e, &b);
        storage::set_daily_buy(&e, &daily);

        let mut u = storage::usage(&e);
        u.buys += 1;
        u.usdc_volume = math::add(&e, u.usdc_volume, usdc_amount);
        u.ustry_volume = math::add(&e, u.ustry_volume, out);
        if storage::record_buyer(&e, &buyer) {
            u.unique_buyers += 1;
        }
        storage::set_usage(&e, &u);

        token::TokenClient::new(&e, &t.ustry).transfer(&me, &buyer, &out);

        UstryBought {
            buyer,
            usdc_in: usdc_amount,
            ustry_out: out,
            price,
        }
        .publish(&e);
        out
    }

    /// USTRY that `usdc_amount` buys at the current buy price (no checks
    /// besides the sign; `buy_info().open` says whether buying is possible).
    pub fn preview_buy(e: Env, usdc_amount: i128) -> i128 {
        if usdc_amount < 0 {
            panic_with_error!(&e, VaultError::InvalidAmount);
        }
        let nav = storage::nav(&e).nav;
        math::ustry_for_usdc_at_spread(&e, usdc_amount, nav, CONFIG.buy_spread_bps)
    }

    pub fn buy_info(e: Env) -> BuyInfo {
        let n = storage::nav(&e);
        let t = now(&e);
        let price = math::buy_price(&e, n.nav, CONFIG.buy_spread_bps);
        let cap = math::bps_floor(&e, total_assets(&e), CONFIG.buy_daily_cap_bps);
        let used = storage::daily_buy(&e, t / DAY).used;
        let remaining = if cap > used { cap - used } else { 0 };
        let ustry = storage::book(&e).ustry;
        let open = !storage::paused(&e)
            && storage::mode(&e) == Mode::Normal
            && is_fresh(&n, t)
            && oracle(&e).nav().nav <= price
            && remaining >= CONFIG.min_buy
            && ustry > 0;
        BuyInfo {
            price,
            nav: n.nav,
            spread_bps: CONFIG.buy_spread_bps,
            daily_cap: cap,
            used_today: used,
            remaining_today: remaining,
            ustry_available: ustry,
            min_buy: CONFIG.min_buy,
            open,
        }
    }

    /// buy_ustry counters: purchases, USDC and USTRY volume, distinct buyers.
    pub fn usage_stats(e: Env) -> UsageStats {
        storage::usage(&e)
    }

    /// Number of buy_ustry purchases made by `buyer`.
    pub fn buyer_purchases(e: Env, buyer: Address) -> u64 {
        storage::buyer_count(&e, &buyer)
    }

    // ------------------------------------------------------------ guardian

    /// Stops deposits, instant exits and buy_ustry. Never the queue.
    pub fn pause(e: Env) {
        let guardian = storage::roles(&e).guardian;
        guardian.require_auth();
        storage::bump_instance(&e);
        storage::set_paused(&e, true);
        Paused { by: guardian }.publish(&e);
    }

    pub fn unpause(e: Env) {
        let guardian = storage::roles(&e).guardian;
        guardian.require_auth();
        storage::bump_instance(&e);
        storage::set_paused(&e, false);
        Unpaused { by: guardian }.publish(&e);
    }

    pub fn paused(e: Env) -> bool {
        storage::paused(&e)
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

/// One clock for NAV staleness, rate limits, rewards and vesting.
#[cfg(feature = "demo")]
pub(crate) fn now(e: &Env) -> u64 {
    oracle(e).now()
}

#[cfg(not(feature = "demo"))]
pub(crate) fn now(e: &Env) -> u64 {
    e.ledger().timestamp()
}

/// Assets not owed to anyone: gross minus settled claims, minus pending
/// requests (at their request-time value). Never below 0.
pub(crate) fn total_assets(e: &Env) -> i128 {
    total_assets_at(e, storage::nav(e).nav)
}

fn total_assets_at(e: &Env, nav: i128) -> i128 {
    let b = storage::book(e);
    (unsettled_assets_at(e, nav) - b.pending).max(0)
}

/// usdc + ustry * nav - reserved: everything that still backs shares,
/// including the escrowed shares of pending requests.
fn unsettled_assets_at(e: &Env, nav: i128) -> i128 {
    let b = storage::book(e);
    let gross = math::add(e, b.usdc, math::ustry_value(e, b.ustry, nav));
    math::sub(e, gross, b.reserved)
}

/// Supply used for the share price: escrowed queue shares are excluded,
/// just as their value is excluded from `total_assets`.
pub(crate) fn active_supply(e: &Env) -> i128 {
    math::sub(e, total_supply(e), storage::queue(e).escrowed)
}

fn require_not_paused(e: &Env) {
    if storage::paused(e) {
        panic_with_error!(e, VaultError::Paused);
    }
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

/// `sync_nav` without the instance bump. Runs at the start of every action
/// that prices something with the NAV.
fn sync_nav_internal(e: &Env) -> SyncResult {
    let cur = storage::nav(e);
    let proposed = oracle(e).nav();
    if proposed.as_of <= cur.as_of {
        return SyncResult::Unchanged;
    }

    match check_nav(e, &cur, &proposed, now(e)) {
        Err(reason) => {
            NavRejected {
                proposed: proposed.nav,
                current: cur.nav,
                reason,
            }
            .publish(e);
            SyncResult::Rejected
        }
        Ok(soft_drop) => {
            accept_nav(e, &cur, &proposed, false);
            if soft_drop {
                set_mode(e, Mode::ExitOnly);
            }
            SyncResult::Accepted
        }
    }
}

/// Call after `sync_nav_internal`: the oracle must publish the accepted NAV.
/// Otherwise its value was refused or waits for the guardian, and trading at
/// the accepted price would let the caller profit from the difference.
fn require_nav_settled(e: &Env) {
    if oracle(e).nav().nav != storage::nav(e).nav {
        panic_with_error!(e, VaultError::NavPending);
    }
}

/// min(accepted NAV, oracle NAV): what the withdrawal queue prices with.
fn queue_nav(e: &Env) -> i128 {
    storage::nav(e).nav.min(oracle(e).nav().nav).max(0)
}

fn accept_nav(e: &Env, cur: &NavData, p: &NavData, forced: bool) {
    storage::set_nav(e, p);
    if !forced {
        rewards::take_performance_fee(e, cur.nav, p.nav);
    }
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
    let gross = math::assets_for_shares(e, shares, active_supply(e), ta);
    let fee = math::bps_ceil(e, gross, CONFIG.exit_fee_bps);
    WithdrawPreview {
        usdc: gross - fee,
        fee,
    }
}

/// Take `usdc_amount` from `from`, book it, rebalance and mint shares to `to`.
/// Shares are priced on the value the deposit actually added after the
/// rebalance. The first deposit also locks the dead shares in the vault.
fn deposit_usdc(e: &Env, from: &Address, usdc_amount: i128, to: &Address) -> i128 {
    let supply = active_supply(e);
    let ta_before = total_assets(e);

    let t = storage::tokens(e);
    token::TokenClient::new(e, &t.usdc).transfer(from, e.current_contract_address(), &usdc_amount);
    let mut b = storage::book(e);
    b.usdc = math::add(e, b.usdc, usdc_amount);
    storage::set_book(e, &b);

    rebalance_internal(e);

    let added = math::sub(e, total_assets(e), ta_before);
    if added <= 0 {
        panic_with_error!(e, VaultError::ZeroOutput);
    }
    let mut shares = math::shares_for_assets(e, added, supply, ta_before);
    if supply == 0 {
        if shares <= CONFIG.dead_shares {
            panic_with_error!(e, VaultError::DepositTooSmall);
        }
        TotalSupply::mint(e, &e.current_contract_address(), CONFIG.dead_shares);
        shares -= CONFIG.dead_shares;
    }
    if shares <= 0 {
        panic_with_error!(e, VaultError::ZeroOutput);
    }
    TotalSupply::mint(e, to, shares);
    shares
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
        redeem_ustry(e, amount);
    }
}

/// Sell `amount` USTRY back to the issuer at its NAV and book the USDC.
/// The issuer burns the vault's USTRY, which needs the vault's authorization
/// for that nested call.
fn redeem_ustry(e: &Env, amount: i128) -> i128 {
    let t = storage::tokens(e);
    let me = e.current_contract_address();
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
    let got = oracle(e).redeem(&me, &amount);
    let mut b = storage::book(e);
    b.ustry = math::sub(e, b.ustry, amount);
    b.usdc = math::add(e, b.usdc, got);
    storage::set_book(e, &b);
    Rebalanced {
        usdc_in: 0,
        usdc_out: got,
        ustry_delta: -amount,
    }
    .publish(e);
    got
}

mod test;
