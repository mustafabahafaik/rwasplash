#![cfg(test)]
extern crate std;

use super::*;
use mock_etherfuse::{MockEtherfuse, MockEtherfuseClient};
use soroban_sdk::{
    testutils::{Address as _, Events as _, Ledger, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    Address, Env, Event as _, IntoVal,
};

const ONE: i128 = SCALE; // 1.0 USDC / USTRY / NAV
const START: u64 = 1_000_000;
const NAV0: i128 = 10_700_000; // 1.07
const V: i128 = 1_000; // virtual shares

fn err(e: VaultError) -> soroban_sdk::Error {
    e.into()
}

struct T<'a> {
    env: Env,
    admin: Address,
    guardian: Address,
    treasury: Address,
    usdc: Address,
    ustry: Address,
    ef: MockEtherfuseClient<'a>,
    vault: SavingsVaultClient<'a>,
}

impl<'a> T<'a> {
    fn usdc(&self) -> TokenClient<'a> {
        TokenClient::new(&self.env, &self.usdc)
    }
    fn ustry(&self) -> TokenClient<'a> {
        TokenClient::new(&self.env, &self.ustry)
    }
    /// The vault's SEP-41 share token interface.
    fn shares(&self) -> TokenClient<'a> {
        TokenClient::new(&self.env, &self.vault.address)
    }
    fn user(&self, usdc: i128) -> Address {
        let u = Address::generate(&self.env);
        StellarAssetClient::new(&self.env, &self.usdc).mint(&u, &usdc);
        u
    }
    fn supply(&self) -> i128 {
        self.vault.total_supply()
    }
    /// Supply used for the share price: total minus queue escrow.
    fn active_supply(&self) -> i128 {
        self.supply() - self.vault.queue_info().escrowed_shares
    }
    /// Shares worth (gross, before fee) at most `usdc`.
    fn shares_worth(&self, usdc: i128) -> i128 {
        usdc * (self.active_supply() + V) / (self.vault.total_assets() + 1)
    }
    /// Move the clock `days` forward and accrue NAV at `apr_bps`, then sync.
    fn advance_days(&self, days: u32, apr_bps: u32) {
        #[cfg(feature = "demo")]
        self.ef.demo_advance(&days, &apr_bps);
        #[cfg(not(feature = "demo"))]
        {
            let t = self.env.ledger().timestamp() + days as u64 * DAY;
            self.env.ledger().set_timestamp(t);
            let n = self.ef.nav().nav;
            let grown = n + n * apr_bps as i128 * days as i128 / (10_000 * 365);
            self.ef.set_nav(&grown, &t);
        }
        assert_eq!(self.vault.sync_nav(), SyncResult::Accepted);
    }
    /// Move the clock forward without changing the NAV value, then sync.
    fn next_day(&self) {
        #[cfg(feature = "demo")]
        self.ef.demo_advance(&1, &0);
        #[cfg(not(feature = "demo"))]
        {
            let t = self.env.ledger().timestamp() + DAY;
            self.env.ledger().set_timestamp(t);
            self.ef.set_nav(&self.ef.nav().nav, &t);
        }
        assert_eq!(self.vault.sync_nav(), SyncResult::Accepted);
    }
    /// Let `days` pass without any NAV update from the oracle. Not with
    /// `demo_advance`: that publishes a NAV, which the next action would sync.
    fn wait_days(&self, days: u32) {
        let t = self.env.ledger().timestamp() + days as u64 * DAY;
        self.env.ledger().set_timestamp(t);
    }
    fn accrued(&self, who: &Address) -> i128 {
        self.vault.user_rewards(who).accrued
    }
    /// Sponsor with `usdc` funds a campaign of `days`.
    fn fund(&self, usdc: i128, days: u64) -> Address {
        let sponsor = self.user(usdc);
        self.vault.fund_epoch(&sponsor, &usdc, &(days * DAY));
        sponsor
    }
    /// Invariant 7 (CLAUDE.md) and reserve backing. `holders` must list every
    /// account that has ever held user shares.
    fn check_rewards(&self, holders: &[Address]) {
        let i = self.vault.reward_info();
        let mut owed = 0;
        for h in holders {
            let r = self.vault.user_rewards(h);
            // vested <= allocated
            assert!(r.vested >= 0 && r.unvested >= 0 && r.accrued >= 0);
            assert!(r.vested <= r.vesting);
            assert_eq!(r.vesting, r.vested + r.unvested);
            owed += r.accrued + r.vesting;
        }
        for x in [self.vault.address.clone(), self.treasury.clone()] {
            let r = self.vault.user_rewards(&x);
            assert_eq!((r.accrued, r.vesting), (0, 0), "vault/treasury never earn");
        }
        // paid + accrued <= funded
        assert!(
            i.released_total + owed <= i.funded_total,
            "paid + owed > funded"
        );
        // The vault holds enough reward shares for everything it owes.
        let undistributed = if i.closed {
            0
        } else {
            i.budget - i.distributed
        };
        assert!(undistributed >= 0 && i.distributed <= i.budget);
        assert!(
            i.reserve_total >= i.reserve + undistributed + owed,
            "reserve under-backed"
        );
        // The user supply is what users hold.
        let held: i128 = holders.iter().map(|h| self.shares().balance(h)).sum();
        assert_eq!(i.user_supply, held);
    }
    /// Oracle publishes `nav` a minute from now (stamped with the oracle clock).
    fn post_nav(&self, nav: i128) {
        self.post_nav_after(60, nav);
    }
    /// Oracle publishes `nav` after `secs`; the vault is not synced.
    fn post_nav_after(&self, secs: u64, nav: i128) {
        let t = self.env.ledger().timestamp() + secs;
        self.env.ledger().set_timestamp(t);
        self.ef.set_nav(&nav, &self.ef.now());
    }
    /// Invariants 1 and 2 (CLAUDE.md), checked after every action in the tests.
    fn check_invariants(&self) {
        let ta = self.vault.total_assets();
        let b = self.vault.accounting();
        // 1. value of all (non-escrowed) shares <= total assets; accounting <= real balances.
        assert!(self.vault.value_of(&self.active_supply()) <= ta);
        assert!(b.usdc <= self.usdc().balance(&self.vault.address));
        assert!(b.ustry <= self.ustry().balance(&self.vault.address));
        // 2. buffer >= reserved claims >= 0. Settled claims are held in USDC;
        //    pending requests are covered by the assets that still back them.
        assert!(b.reserved >= 0 && b.usdc >= b.reserved);
        let q = self.vault.queue_info();
        assert!(q.pending_usdc >= 0 && q.reserved_claims == q.pending_usdc + q.reserved_usdc);
        let gross = b.usdc + b.ustry * self.vault.nav_info().nav / SCALE;
        assert!(q.reserved_claims <= gross);
        // Escrowed shares are really held by the vault.
        assert!(self.shares().balance(&self.vault.address) >= q.escrowed_shares);
        // 5. daily used <= cap.
        let bi = self.vault.buffer_info();
        assert!(bi.used_today <= bi.daily_cap);
    }
    /// Share price as (total_assets + 1, supply + V).
    fn price(&self) -> (i128, i128) {
        (self.vault.total_assets() + 1, self.active_supply() + V)
    }
    /// Same, with the USTRY valued at `nav` instead of the accepted NAV.
    fn price_at(&self, nav: i128) -> (i128, i128) {
        let b = self.vault.accounting();
        let ta = b.usdc + b.ustry * nav / SCALE - b.reserved - b.pending;
        (ta.max(0) + 1, self.active_supply() + V)
    }
}

/// Invariant 3: price never drops. (a0/b0) <= (a1/b1).
fn assert_price_not_lower(before: (i128, i128), after: (i128, i128)) {
    assert!(
        after.0 * before.1 >= before.0 * after.1,
        "share price dropped"
    );
}

fn setup<'a>() -> T<'a> {
    let env = Env::default();
    env.mock_all_auths();
    env.ledger().set_timestamp(START);

    let admin = Address::generate(&env);
    let guardian = Address::generate(&env);
    let treasury = Address::generate(&env);
    let updater = Address::generate(&env);

    let usdc = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    let ustry = env
        .register_stellar_asset_contract_v2(Address::generate(&env))
        .address();
    let ef_id = env.register(
        MockEtherfuse,
        (admin.clone(), updater, usdc.clone(), ustry.clone(), NAV0),
    );
    StellarAssetClient::new(&env, &ustry).set_admin(&ef_id);
    StellarAssetClient::new(&env, &usdc).mint(&ef_id, &(10_000_000 * ONE));

    let vault_id = env.register(
        SavingsVault,
        (
            admin.clone(),
            guardian.clone(),
            treasury.clone(),
            usdc.clone(),
            ustry.clone(),
            ef_id.clone(),
        ),
    );

    T {
        ef: MockEtherfuseClient::new(&env, &ef_id),
        vault: SavingsVaultClient::new(&env, &vault_id),
        env,
        admin,
        guardian,
        treasury,
        usdc,
        ustry,
    }
}

// ---------------------------------------------------------------- setup / token

#[test]
fn constructor_sets_token_metadata_and_nav() {
    let t = setup();
    assert_eq!(
        t.shares().name(),
        String::from_str(&t.env, "RWASplash Savings Share")
    );
    assert_eq!(t.shares().symbol(), String::from_str(&t.env, "spUSD"));
    // 7 asset decimals + 3 virtual-offset decimals (OZ convention).
    assert_eq!(t.shares().decimals(), 10);
    assert_eq!(SHARE_DECIMALS, 10);
    assert_eq!(t.vault.config().share_decimals, 10);
    let n = t.vault.nav_info();
    assert_eq!(n.nav, NAV0);
    assert!(n.fresh);
    assert_eq!(n.mode, Mode::Normal);
    assert_eq!(t.vault.total_assets(), 0);
    assert_eq!(t.vault.now(), START);
    let _ = (&t.admin, &t.guardian);
}

#[test]
fn deposit_100_usdc_shows_about_100_spusd_with_10_decimals() {
    let t = setup();
    let one_share = 10_i128.pow(t.shares().decimals());
    assert_eq!(one_share, 10_000_000_000);

    // First depositor: pays the 1_000 dead shares and 1 stroop of rounding.
    let a = t.user(100 * ONE);
    let sa = t.vault.deposit(&a, &(100 * ONE), &0);
    assert_eq!(sa, 999_999_998_000); // 99.9999998000 spUSD
    assert_eq!(sa / one_share, 99);
    assert!(sa > 100 * one_share - one_share / 1_000); // within 0.001 spUSD of 100

    // Any later depositor at the same NAV: also ~100 spUSD for 100 USDC.
    let b = t.user(100 * ONE);
    let sb = t.vault.deposit(&b, &(100 * ONE), &0);
    assert!(sb <= 100 * one_share);
    assert!(sb > 100 * one_share - one_share / 1_000);

    // And 1 spUSD is worth ~1 USDC.
    let v = t.vault.value_of(&one_share);
    assert!(v <= ONE && v > ONE - 10);
    t.check_invariants();
}

#[test]
#[should_panic]
fn constructor_rejects_oracle_for_other_tokens() {
    let t = setup();
    let other = t
        .env
        .register_stellar_asset_contract_v2(Address::generate(&t.env))
        .address();
    t.env.register(
        SavingsVault,
        (
            t.admin.clone(),
            t.guardian.clone(),
            t.admin.clone(),
            other,
            t.ustry.clone(),
            t.ef.address.clone(),
        ),
    );
}

#[test]
fn shares_are_transferable_sep41() {
    let t = setup();
    let a = t.user(1_000 * ONE);
    let b = Address::generate(&t.env);
    let s = t.vault.deposit(&a, &(1_000 * ONE), &0);
    t.shares().transfer(&a, &b, &(s / 2));
    assert_eq!(t.shares().balance(&b), s / 2);
    assert_eq!(t.shares().balance(&a), s - s / 2);
    t.check_invariants();
}

// ---------------------------------------------------------------- deposit

#[test]
fn first_deposit_locks_dead_shares_and_invests_excess() {
    let t = setup();
    let u = t.user(100 * ONE);
    let before = t.price();

    let s = t.vault.deposit(&u, &(100 * ONE), &0);

    // 92 USDC subscribed at 1.07 -> 85.9813084 USTRY, worth 1 stroop less than 92.
    let b = t.vault.accounting();
    assert_eq!(b.usdc, 8 * ONE);
    assert_eq!(b.ustry, 859_813_084);
    assert_eq!(t.vault.total_assets(), 100 * ONE - 1);
    // The depositor bears that stroop; 1_000 dead shares stay in the vault.
    assert_eq!(s, (100 * ONE - 1) * V - 1_000);
    assert_eq!(t.shares().balance(&t.vault.address), 1_000);
    assert_eq!(t.shares().balance(&u), s);
    assert_eq!(t.usdc().balance(&t.vault.address), 8 * ONE);
    assert_eq!(t.ustry().balance(&t.vault.address), 859_813_084);

    assert_price_not_lower(before, t.price());
    t.check_invariants();
}

#[test]
fn deposit_works_with_real_auth_tree() {
    // Only the user's own auth is mocked: the vault's nested auth for
    // usdc.transfer (inside oracle.subscribe) must come from
    // authorize_as_current_contract.
    let t = setup();
    let u = t.user(50 * ONE);
    let amount = 50 * ONE;
    t.env.mock_auths(&[MockAuth {
        address: &u,
        invoke: &MockAuthInvoke {
            contract: &t.vault.address,
            fn_name: "deposit",
            args: (u.clone(), amount, 0_i128).into_val(&t.env),
            sub_invokes: &[MockAuthInvoke {
                contract: &t.usdc,
                fn_name: "transfer",
                args: (u.clone(), t.vault.address.clone(), amount).into_val(&t.env),
                sub_invokes: &[],
            }],
        },
    }]);
    let s = t.vault.deposit(&u, &amount, &0);
    assert!(s > 0);
    assert!(t.vault.accounting().ustry > 0);
}

#[test]
fn deposit_guards() {
    let t = setup();
    let u = t.user(1_000 * ONE);
    assert_eq!(
        t.vault.try_deposit(&u, &(ONE - 1), &0),
        Err(Ok(err(VaultError::BelowMinDeposit)))
    );
    assert_eq!(
        t.vault.try_deposit(&u, &(10 * ONE), &(10 * ONE * V)),
        Err(Ok(err(VaultError::Slippage)))
    );
    // Preview is an upper bound of what deposit mints.
    let p = t.vault.preview_deposit(&(10 * ONE));
    let s = t.vault.deposit(&u, &(10 * ONE), &0);
    assert!(s <= p);
    // Second deposit priced at the current share price.
    let p2 = t.vault.preview_deposit(&(10 * ONE));
    let s2 = t.vault.deposit(&u, &(10 * ONE), &0);
    assert!(s2 <= p2);
    t.check_invariants();
}

#[test]
fn donations_do_not_change_share_price() {
    let t = setup();
    let u = t.user(1_000 * ONE);
    t.vault.deposit(&u, &(500 * ONE), &0);
    let ta = t.vault.total_assets();
    let val = t.vault.value_of(&(ONE * V));

    // Someone sends USDC and USTRY straight to the vault.
    t.usdc().transfer(&u, &t.vault.address, &(100 * ONE));
    t.ef.subscribe(&u, &(107 * ONE));
    t.ustry().transfer(&u, &t.vault.address, &(50 * ONE));

    assert_eq!(t.vault.total_assets(), ta);
    assert_eq!(t.vault.value_of(&(ONE * V)), val);
    t.check_invariants();
}

// ---------------------------------------------------------------- instant exit

#[test]
fn withdraw_instant_charges_fee_and_never_returns_more_than_deposit() {
    let t = setup();
    let whale = t.user(100_000 * ONE);
    t.vault.deposit(&whale, &(100_000 * ONE), &0);
    let u = t.user(100 * ONE);
    let s = t.vault.deposit(&u, &(100 * ONE), &0);

    let before = t.price();
    let q = t.vault.preview_withdraw_instant(&s);
    let gross = q.usdc + q.fee;
    assert_eq!(q.fee, (gross * 10 + 9_999) / 10_000); // 10 bps, rounded up
    let out = t.vault.withdraw_instant(&u, &s, &q.usdc);

    assert_eq!(out, q.usdc);
    assert_eq!(t.usdc().balance(&u), out);
    assert!(out <= 100 * ONE); // invariant 4
    assert!(out > 99 * ONE);
    assert_eq!(t.shares().balance(&u), 0);
    assert_eq!(t.vault.buffer_info().used_today, out);
    assert_price_not_lower(before, t.price()); // invariant 3: fee stays inside
    t.check_invariants();
}

#[test]
fn deposit_then_full_exit_never_profits() {
    // Invariant 4 over several amounts (quoted, so caps do not interfere).
    let t = setup();
    let whale = t.user(1_000_000 * ONE);
    t.vault.deposit(&whale, &(1_000_000 * ONE), &0);
    for amount in [ONE, 12_345_678, 9_999_999_999, 123_450_000_000] {
        let u = t.user(amount);
        let before = t.price();
        let s = t.vault.deposit(&u, &amount, &0);
        assert_price_not_lower(before, t.price());
        let q = t.vault.preview_withdraw_instant(&s);
        assert!(q.usdc + q.fee <= amount);
        assert!(q.usdc < amount);
    }
    t.check_invariants();
}

#[test]
fn withdraw_guards_slippage_and_zero() {
    let t = setup();
    let whale = t.user(100_000 * ONE);
    let s = t.vault.deposit(&whale, &(100_000 * ONE), &0);
    assert_eq!(
        t.vault.try_withdraw_instant(&whale, &0, &0),
        Err(Ok(err(VaultError::InvalidAmount)))
    );
    let small = t.shares_worth(10 * ONE);
    assert_eq!(
        t.vault.try_withdraw_instant(&whale, &small, &(10 * ONE)),
        Err(Ok(err(VaultError::Slippage)))
    );
    // 1 share is worth less than a stroop.
    assert_eq!(
        t.vault.try_withdraw_instant(&whale, &1, &0),
        Err(Ok(err(VaultError::ZeroOutput)))
    );
    assert!(s > small);
}

#[test]
fn daily_cap_and_per_user_cap() {
    // Invariant 5. TA ~110k -> daily cap ~2.2k, per-user cap ~550.
    let t = setup();
    let whale = t.user(100_000 * ONE);
    t.vault.deposit(&whale, &(100_000 * ONE), &0);
    let users: std::vec::Vec<Address> = (0..5)
        .map(|_| {
            let u = t.user(2_000 * ONE);
            t.vault.deposit(&u, &(2_000 * ONE), &0);
            u
        })
        .collect();

    // Over the per-user cap.
    let too_much = t.shares_worth(600 * ONE);
    assert_eq!(
        t.vault.try_withdraw_instant(&users[0], &too_much, &0),
        Err(Ok(err(VaultError::UserCapExceeded)))
    );

    // Four users take ~500 each: 2,000 of a ~2,170 cap.
    for u in &users[..4] {
        let s = t.shares_worth(500 * ONE + 600_000);
        t.vault.withdraw_instant(u, &s, &0);
        let left = t.vault.user_remaining_today(u);
        assert!(left < 50 * ONE);
        t.check_invariants();
    }
    // The fifth user is under the user cap but over what is left today.
    let s = t.shares_worth(200 * ONE);
    assert_eq!(
        t.vault.try_withdraw_instant(&users[4], &s, &0),
        Err(Ok(err(VaultError::DailyCapExceeded)))
    );
    let bi = t.vault.buffer_info();
    assert!(bi.used_today <= bi.daily_cap);
    assert!(bi.remaining_today < 200 * ONE);

    // Next day the caps reset.
    t.next_day();
    assert_eq!(t.vault.buffer_info().used_today, 0);
    let s = t.shares_worth(200 * ONE);
    t.vault.withdraw_instant(&users[4], &s, &0);
    t.check_invariants();
}

#[test]
fn use_queue_when_buffer_is_empty_then_rebalance_refills() {
    let t = setup();
    let users: std::vec::Vec<Address> = (0..4)
        .map(|_| {
            let u = t.user(25_000 * ONE);
            t.vault.deposit(&u, &(25_000 * ONE), &0);
            u
        })
        .collect();
    // ~8% of 100k sits in the buffer, the rest in USTRY.
    assert!(t.vault.buffer_info().buffer < 9_000 * ONE);

    // Everyone exits at the per-user cap each day until the buffer runs dry.
    let mut blocked: Option<Address> = None;
    'days: for _ in 0..12 {
        for u in &users {
            let bi = t.vault.buffer_info();
            let want = bi.user_cap * 9 / 10;
            let s = t.shares_worth(want);
            if want > bi.buffer {
                assert_eq!(
                    t.vault.try_withdraw_instant(u, &s, &0),
                    Err(Ok(err(VaultError::UseQueue)))
                );
                blocked = Some(u.clone());
                break 'days;
            }
            t.vault.withdraw_instant(u, &s, &0);
            t.check_invariants();
        }
        t.next_day();
    }
    let blocked = blocked.expect("buffer never ran dry");

    // Permissionless rebalance redeems USTRY back to ~8%.
    let before = t.vault.accounting();
    t.vault.rebalance();
    let after = t.vault.accounting();
    assert!(after.usdc > before.usdc && after.ustry < before.ustry);
    let bi = t.vault.buffer_info();
    assert!(bi.buffer >= bi.target);
    // The user who was sent to the queue can now exit instantly.
    let s = t.shares_worth(bi.user_cap / 2);
    t.vault.withdraw_instant(&blocked, &s, &0);
    t.check_invariants();
}

// ---------------------------------------------------------------- NAV guards

#[test]
fn sync_nav_unchanged_when_oracle_has_nothing_new() {
    let t = setup();
    assert_eq!(t.vault.sync_nav(), SyncResult::Unchanged);
}

/// Invariant 9, part 1: the "attack" NAV 1.07 -> 1.31 (+22%) is rejected.
#[test]
fn attack_nav_1_31_is_rejected() {
    let t = setup();
    let u = t.user(1_500 * ONE);
    t.vault.deposit(&u, &(1_000 * ONE), &0);
    let ta = t.vault.total_assets();

    t.post_nav(13_100_000);
    assert_eq!(t.vault.sync_nav(), SyncResult::Rejected);

    let expected = NavRejected {
        proposed: 13_100_000,
        current: NAV0,
        reason: NavRejectReason::IncreaseTooFast,
    }
    .to_xdr(&t.env, &t.vault.address);
    assert!(t
        .env
        .events()
        .all()
        .filter_by_contract(&t.vault.address)
        .events()
        .contains(&expected));

    let n = t.vault.nav_info();
    assert_eq!(n.nav, NAV0);
    assert_eq!(n.oracle_nav, 13_100_000);
    assert_eq!(t.vault.total_assets(), ta);

    // While the oracle shows a refused price, the vault never trades with it:
    // a deposit is refused instead of buying USTRY at 1.31.
    let book_before = t.vault.accounting();
    assert_eq!(
        t.vault.try_deposit(&u, &(500 * ONE), &0),
        Err(Ok(err(VaultError::NavPending)))
    );
    assert_eq!(t.vault.accounting(), book_before);
    t.check_invariants();
}

/// Invariant 9, part 2 (demo build): demo_advance 30 days at 3.5% APR is accepted.
#[cfg(feature = "demo")]
#[test]
fn demo_advance_30_days_at_3_5_apr_is_accepted() {
    let t = setup();
    let u = t.user(1_000 * ONE);
    let s = t.vault.deposit(&u, &(1_000 * ONE), &0);
    let value_before = t.vault.value_of(&s);

    let posted = t.ef.demo_advance(&30, &350);
    // The vault reads the oracle's clock in demo builds.
    assert_eq!(t.vault.now(), START + 30 * DAY);
    assert_eq!(t.vault.sync_nav(), SyncResult::Accepted);

    let n = t.vault.nav_info();
    assert_eq!(n.nav, posted.nav);
    assert_eq!(n.nav, 10_730_780);
    assert!(n.fresh);
    assert!(t.vault.value_of(&s) > value_before);

    // And the attack is still refused after the advance.
    t.post_nav(13_100_000);
    assert_eq!(t.vault.sync_nav(), SyncResult::Rejected);
    assert_eq!(t.vault.nav_info().nav, 10_730_780);
    t.check_invariants();
}

/// Invariant 9, part 2 (plain build): the same 30-day accrual posted by the
/// updater after 30 days of ledger time is accepted.
#[cfg(not(feature = "demo"))]
#[test]
fn thirty_days_at_3_5_apr_is_accepted() {
    let t = setup();
    let u = t.user(1_000 * ONE);
    let s = t.vault.deposit(&u, &(1_000 * ONE), &0);
    let value_before = t.vault.value_of(&s);

    let now = START + 30 * DAY;
    t.env.ledger().set_timestamp(now);
    let nav = NAV0 + NAV0 * 350 * 30 / (10_000 * 365);
    t.ef.set_nav(&nav, &now);
    assert_eq!(t.vault.sync_nav(), SyncResult::Accepted);
    assert_eq!(t.vault.nav_info().nav, 10_730_780);
    assert!(t.vault.value_of(&s) > value_before);

    t.post_nav(13_100_000);
    assert_eq!(t.vault.sync_nav(), SyncResult::Rejected);
    assert_eq!(t.vault.nav_info().nav, 10_730_780);
    t.check_invariants();
}

#[test]
fn increase_is_limited_per_elapsed_day() {
    let t = setup();
    // One day later: +5 bps allowed, +6 bps rejected.
    let now = START + DAY;
    t.env.ledger().set_timestamp(now);
    t.ef.set_nav(&(NAV0 + NAV0 * 6 / 10_000), &now);
    assert_eq!(t.vault.sync_nav(), SyncResult::Rejected);
    t.env.ledger().set_timestamp(now + 1);
    t.ef.set_nav(&(NAV0 + NAV0 * 5 / 10_000), &(now + 1));
    assert_eq!(t.vault.sync_nav(), SyncResult::Accepted);
}

#[test]
fn out_of_band_nav_is_rejected() {
    let t = setup();
    // Even after a year (increase limit no longer binding) 1.55 is outside the band.
    let now = START + 365 * DAY;
    t.env.ledger().set_timestamp(now);
    t.ef.set_nav(&15_500_000, &now);
    assert_eq!(t.vault.sync_nav(), SyncResult::Rejected);
    let expected = NavRejected {
        proposed: 15_500_000,
        current: NAV0,
        reason: NavRejectReason::OutOfBand,
    }
    .to_xdr(&t.env, &t.vault.address);
    assert!(t.env.events().all().events().contains(&expected));
    assert_eq!(t.vault.nav_info().nav, NAV0);
}

#[test]
fn soft_drop_switches_to_exit_only() {
    let t = setup();
    let u = t.user(200_000 * ONE);
    let s = t.vault.deposit(&u, &(100_000 * ONE), &0);

    t.post_nav(10_600_000); // -93 bps
    assert_eq!(t.vault.sync_nav(), SyncResult::Accepted);
    assert_eq!(t.vault.mode(), Mode::ExitOnly);
    assert_eq!(t.vault.nav_info().nav, 10_600_000);

    // Deposits blocked, instant exits still open.
    assert_eq!(
        t.vault.try_deposit(&u, &(10 * ONE), &0),
        Err(Ok(err(VaultError::ExitOnly)))
    );
    t.vault.withdraw_instant(&u, &(s / 1_000), &0);
    // No USTRY is bought while ExitOnly, even with excess USDC.
    t.check_invariants();

    // Only the admin can resume.
    t.vault.resume();
    assert_eq!(
        t.env.auths()[0].0,
        t.admin,
        "resume must be authorized by the admin"
    );
    assert_eq!(t.vault.mode(), Mode::Normal);
    t.vault.deposit(&u, &(10 * ONE), &0);
}

#[test]
fn small_drop_stays_normal() {
    let t = setup();
    t.post_nav(NAV0 - NAV0 * 50 / 10_000); // exactly -50 bps
    assert_eq!(t.vault.sync_nav(), SyncResult::Accepted);
    assert_eq!(t.vault.mode(), Mode::Normal);
}

#[test]
fn hard_drop_is_rejected_until_guardian_accepts() {
    let t = setup();
    t.post_nav(10_000_000); // -654 bps
    assert_eq!(t.vault.sync_nav(), SyncResult::Rejected);
    assert_eq!(t.vault.nav_info().nav, NAV0);
    assert_eq!(t.vault.mode(), Mode::Normal);

    t.vault.guardian_accept_nav();
    assert_eq!(t.env.auths()[0].0, t.guardian);
    assert_eq!(t.vault.nav_info().nav, 10_000_000);
    assert_eq!(t.vault.mode(), Mode::ExitOnly);

    // Nothing newer -> cannot force again; increases can never be forced.
    assert_eq!(
        t.vault.try_guardian_accept_nav(),
        Err(Ok(err(VaultError::NoNewNav)))
    );
    t.post_nav(13_000_000);
    assert_eq!(
        t.vault.try_guardian_accept_nav(),
        Err(Ok(err(VaultError::NotADrop)))
    );
}

#[test]
fn stale_nav_blocks_deposit_and_instant_exit() {
    let t = setup();
    let u = t.user(200_000 * ONE);
    let s = t.vault.deposit(&u, &(100_000 * ONE), &0);

    t.env.ledger().set_timestamp(START + 36 * 3_600 + 1);
    assert!(!t.vault.nav_info().fresh);
    assert_eq!(
        t.vault.try_deposit(&u, &(10 * ONE), &0),
        Err(Ok(err(VaultError::StaleNav)))
    );
    assert_eq!(
        t.vault.try_withdraw_instant(&u, &(s / 1_000), &0),
        Err(Ok(err(VaultError::StaleNav)))
    );

    // A fresh NAV re-opens both.
    let now = t.ef.now();
    t.ef.set_nav(&NAV0, &now);
    assert_eq!(t.vault.sync_nav(), SyncResult::Accepted);
    t.vault.deposit(&u, &(10 * ONE), &0);
    t.vault.withdraw_instant(&u, &(s / 1_000), &0);
    t.check_invariants();
}

// ---------------------------------------------------------------- withdrawal queue

/// Ids of requests that are no longer pending, in id order.
fn settled_ids(t: &T) -> std::vec::Vec<u64> {
    let mut out = std::vec::Vec::new();
    for id in 0..t.vault.queue_info().next_id {
        let r = t.vault.withdraw_request(&id);
        if r.status != RequestStatus::Pending {
            out.push(r.id);
        }
    }
    out
}

#[test]
fn request_escrows_shares_and_is_price_neutral() {
    let t = setup();
    let a = t.user(1_000 * ONE);
    let sa = t.vault.deposit(&a, &(1_000 * ONE), &0);
    let before = t.price();
    let value = t.vault.value_of(&(sa / 2));

    let id = t.vault.request_withdraw(&a, &(sa / 2));
    assert_eq!(id, 0);
    assert_eq!(t.shares().balance(&a), sa - sa / 2);
    let r = t.vault.withdraw_request(&id);
    assert_eq!(r.status, RequestStatus::Pending);
    assert_eq!(r.value_at_request, value);
    let q = t.vault.queue_info();
    assert_eq!(
        (q.pending_count, q.pending_usdc, q.escrowed_shares),
        (1, value, sa / 2)
    );
    assert_price_not_lower(before, t.price());
    t.check_invariants();
}

#[test]
fn queue_is_fifo_and_never_skips() {
    let t = setup();
    let big = t.user(1_000 * ONE);
    let small = t.user(1_000 * ONE);
    let sb = t.vault.deposit(&big, &(1_000 * ONE), &0);
    let ss = t.vault.deposit(&small, &(1_000 * ONE), &0);
    let buffer = t.vault.queue_info().buffer;

    // id 0 needs more than the buffer, id 1 would fit in it.
    let id0 = t.vault.request_withdraw(&big, &(sb / 2));
    let id1 = t.vault.request_withdraw(&small, &t.shares_worth(10 * ONE));
    assert!(t.vault.withdraw_request(&id0).value_at_request > buffer);
    assert!(t.vault.withdraw_request(&id1).value_at_request < buffer);

    // Oracle publishes a NAV the vault refuses: no redemptions, so id 0
    // cannot be paid, and id 1 must wait behind it.
    t.post_nav(NAV0 * 110 / 100);
    assert_eq!(t.vault.process_queue(&10), 0);
    assert_eq!(t.vault.queue_info().head, 0);
    assert_eq!(
        t.vault.withdraw_request(&id1).status,
        RequestStatus::Pending
    );
    t.check_invariants();

    // Once the NAV is accepted, USTRY is redeemed and both settle in order.
    t.post_nav(NAV0 + 2);
    assert_eq!(t.vault.sync_nav(), SyncResult::Accepted);
    assert_eq!(t.vault.process_queue(&1), 1);
    assert_eq!(settled_ids(&t), [id0]);
    t.check_invariants();
    assert_eq!(t.vault.process_queue(&1), 1);
    assert_eq!(settled_ids(&t), [id0, id1]);
    assert_eq!(t.vault.queue_info().pending_count, 0);
    assert_eq!(t.vault.process_queue(&5), 0);
    let _ = ss;
    t.check_invariants();
}

#[test]
fn each_request_is_claimed_once_by_its_owner() {
    let t = setup();
    let a = t.user(500 * ONE);
    let sa = t.vault.deposit(&a, &(500 * ONE), &0);
    let id = t.vault.request_withdraw(&a, &(sa / 5));

    assert_eq!(t.vault.try_claim(&id), Err(Ok(err(VaultError::NotSettled))));
    assert_eq!(t.vault.process_queue(&10), 1);
    let r = t.vault.withdraw_request(&id);
    assert_eq!(r.status, RequestStatus::Settled);
    assert_eq!(t.vault.queue_info().reserved_usdc, r.payout);
    t.check_invariants();

    // Someone else cannot claim it: only the owner's auth is accepted.
    let thief = Address::generate(&t.env);
    t.env.mock_auths(&[MockAuth {
        address: &thief,
        invoke: &MockAuthInvoke {
            contract: &t.vault.address,
            fn_name: "claim",
            args: (id,).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    assert!(t.vault.try_claim(&id).is_err());
    t.env.mock_all_auths();

    let usdc_before = t.usdc().balance(&a);
    assert_eq!(t.vault.claim(&id), r.payout);
    assert_eq!(
        t.env.auths()[0].0,
        a,
        "claim must be authorized by the owner"
    );
    assert_eq!(t.usdc().balance(&a), usdc_before + r.payout);
    assert_eq!(t.vault.withdraw_request(&id).status, RequestStatus::Claimed);
    assert_eq!(t.vault.queue_info().reserved_usdc, 0);
    assert_eq!(t.vault.user_requests(&a).len(), 0);

    assert_eq!(
        t.vault.try_claim(&id),
        Err(Ok(err(VaultError::AlreadyClaimed)))
    );
    assert_eq!(
        t.vault.try_claim(&99),
        Err(Ok(err(VaultError::RequestNotFound)))
    );
    assert_eq!(t.usdc().balance(&a), usdc_before + r.payout);
    t.check_invariants();
}

#[test]
fn payout_is_lower_value_when_nav_falls() {
    let t = setup();
    let a = t.user(1_000 * ONE);
    let sa = t.vault.deposit(&a, &(1_000 * ONE), &0);
    let id = t.vault.request_withdraw(&a, &(sa / 2));
    let at_request = t.vault.withdraw_request(&id).value_at_request;

    t.post_nav(NAV0 - NAV0 * 40 / 10_000); // -40 bps: accepted, still Normal
    assert_eq!(t.vault.sync_nav(), SyncResult::Accepted);
    assert_eq!(t.vault.mode(), Mode::Normal);
    t.check_invariants();

    assert_eq!(t.vault.process_queue(&10), 1);
    let r = t.vault.withdraw_request(&id);
    assert!(
        r.payout < at_request,
        "NAV fell: the lower settlement value is paid"
    );
    assert!(r.payout > at_request * 9_950 / 10_000);
    assert_eq!(t.vault.claim(&id), r.payout);
    t.check_invariants();
}

#[test]
fn payout_is_capped_at_request_value_when_nav_rises() {
    let t = setup();
    let a = t.user(1_000 * ONE);
    let b = t.user(1_000 * ONE);
    let sa = t.vault.deposit(&a, &(1_000 * ONE), &0);
    let sb = t.vault.deposit(&b, &(1_000 * ONE), &0);
    let id = t.vault.request_withdraw(&a, &(sa / 2));
    let at_request = t.vault.withdraw_request(&id).value_at_request;
    let b_before = t.vault.value_of(&sb);

    t.advance_days(30, 350);
    t.check_invariants();
    assert_eq!(t.vault.process_queue(&10), 1);
    let r = t.vault.withdraw_request(&id);
    // NAV rose: the request-time value is paid, minus at most 1 stroop of
    // rounding from the USTRY redemption this request needed (vault-favoring).
    assert!(
        r.payout <= at_request && r.payout >= at_request - 1,
        "request-time value is paid"
    );
    // The pending request's share of the gain went to the remaining holders.
    assert!(t.vault.value_of(&sb) > b_before);
    assert_eq!(t.vault.claim(&id), r.payout);
    t.check_invariants();
}

#[test]
fn queue_runs_while_paused_and_only_guardian_pauses() {
    let t = setup();
    let a = t.user(1_000 * ONE);
    let sa = t.vault.deposit(&a, &(500 * ONE), &0);

    // A stranger cannot pause.
    let stranger = Address::generate(&t.env);
    t.env.mock_auths(&[MockAuth {
        address: &stranger,
        invoke: &MockAuthInvoke {
            contract: &t.vault.address,
            fn_name: "pause",
            args: ().into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    assert!(t.vault.try_pause().is_err());
    t.env.mock_all_auths();

    t.vault.pause();
    assert_eq!(
        t.env.auths()[0].0,
        t.guardian,
        "pause must be authorized by the guardian"
    );
    assert!(t.vault.paused());
    assert!(t.vault.queue_info().paused);

    // Deposits and instant exits stop...
    assert_eq!(
        t.vault.try_deposit(&a, &(10 * ONE), &0),
        Err(Ok(err(VaultError::Paused)))
    );
    assert_eq!(
        t.vault.try_withdraw_instant(&a, &t.shares_worth(ONE), &0),
        Err(Ok(err(VaultError::Paused)))
    );
    // ...the queue never does.
    let id = t.vault.request_withdraw(&a, &(sa / 10));
    assert_eq!(t.vault.process_queue(&10), 1);
    assert!(t.vault.claim(&id) > 0);
    t.check_invariants();

    t.vault.unpause();
    assert_eq!(t.env.auths()[0].0, t.guardian);
    assert!(!t.vault.paused());
    t.vault.deposit(&a, &(10 * ONE), &0);
    t.check_invariants();
}

#[test]
fn fourth_open_request_and_tiny_request_are_rejected() {
    let t = setup();
    let a = t.user(1_000 * ONE);
    t.vault.deposit(&a, &(1_000 * ONE), &0);
    let ten = t.shares_worth(10 * ONE);

    assert_eq!(
        t.vault.try_request_withdraw(&a, &t.shares_worth(ONE / 2)),
        Err(Ok(err(VaultError::BelowMinWithdraw)))
    );
    assert_eq!(
        t.vault.try_request_withdraw(&a, &0),
        Err(Ok(err(VaultError::InvalidAmount)))
    );

    let id0 = t.vault.request_withdraw(&a, &ten);
    t.vault.request_withdraw(&a, &ten);
    t.vault.request_withdraw(&a, &ten);
    assert_eq!(t.vault.user_requests(&a).len(), 3);
    assert_eq!(
        t.vault.try_request_withdraw(&a, &ten),
        Err(Ok(err(VaultError::TooManyRequests)))
    );

    // Settled but unclaimed requests still count as open...
    assert_eq!(t.vault.process_queue(&1), 1);
    assert_eq!(
        t.vault.try_request_withdraw(&a, &ten),
        Err(Ok(err(VaultError::TooManyRequests)))
    );
    // ...until claimed.
    t.vault.claim(&id0);
    assert_eq!(t.vault.user_requests(&a).len(), 2);
    t.vault.request_withdraw(&a, &ten);
    t.check_invariants();
}

#[test]
fn invariants_hold_through_mixed_queue_activity() {
    let t = setup();
    let users: std::vec::Vec<Address> = (0..4).map(|_| t.user(5_000 * ONE)).collect();
    for u in &users {
        t.vault.deposit(u, &(2_000 * ONE), &0);
        t.check_invariants();
    }
    let mut ids = std::vec::Vec::new();
    for (i, u) in users.iter().enumerate() {
        let before = t.price();
        let s = t.shares().balance(u) / (i as i128 + 2);
        ids.push(t.vault.request_withdraw(u, &s));
        assert_price_not_lower(before, t.price());
        t.check_invariants();
    }

    // Instant exit and a deposit while requests are pending.
    t.vault
        .withdraw_instant(&users[0], &t.shares_worth(5 * ONE), &0);
    t.check_invariants();
    t.vault.deposit(&users[1], &(100 * ONE), &0);
    t.check_invariants();

    // Partial processing, a NAV rise, the rest.
    let before = t.price();
    assert_eq!(t.vault.process_queue(&2), 2);
    assert_price_not_lower(before, t.price());
    t.check_invariants();
    t.advance_days(7, 350);
    t.check_invariants();
    assert_eq!(t.vault.process_queue(&10), 2);
    t.check_invariants();

    for (u, id) in users.iter().zip(ids.iter()) {
        let r = t.vault.withdraw_request(id);
        assert!(r.payout <= r.value_at_request);
        let before = t.usdc().balance(u);
        assert_eq!(t.vault.claim(id), r.payout);
        assert_eq!(t.usdc().balance(u), before + r.payout);
        t.check_invariants();
    }
    let q = t.vault.queue_info();
    assert_eq!(
        (q.pending_usdc, q.reserved_usdc, q.escrowed_shares),
        (0, 0, 0)
    );

    // Everyone exits through the queue: nobody gets more than they put in.
    for u in &users {
        let s = t.shares().balance(u);
        if t.vault.value_of(&s) >= ONE {
            let id = t.vault.request_withdraw(u, &s);
            t.vault.process_queue(&10);
            t.vault.claim(&id);
            t.check_invariants();
        }
    }
    for u in &users {
        assert!(t.usdc().balance(u) <= 5_000 * ONE + 5 * ONE);
    }
}

// ---------------------------------------------------------------- rewards

#[test]
fn performance_fee_only_on_nav_gains_above_high_water_mark() {
    let t = setup();
    let u = t.user(100_000 * ONE);
    let s = t.vault.deposit(&u, &(100_000 * ONE), &0);

    // NAV falls 40 bps: accepted, no fee.
    t.post_nav(NAV0 - NAV0 * 40 / 10_000);
    assert_eq!(t.vault.sync_nav(), SyncResult::Accepted);
    assert_eq!(t.shares().balance(&t.treasury), 0);
    assert_eq!(t.vault.reward_info().reserve, 0);

    // Recovery back to the previous high: still no fee (high-water mark).
    t.wait_days(10);
    t.post_nav(NAV0);
    assert_eq!(t.vault.sync_nav(), SyncResult::Accepted);
    assert_eq!(t.shares().balance(&t.treasury), 0);
    assert_eq!(t.vault.reward_info().reserve, 0);
    t.check_invariants();

    // A new high: 10 % of the gain, 5 % treasury + 5 % reward reserve.
    t.wait_days(10);
    let before = t.vault.value_of(&s);
    let ustry = t.vault.accounting().ustry;
    let nav1 = NAV0 + NAV0 * 30 / 10_000;
    t.post_nav(nav1);
    assert_eq!(t.vault.sync_nav(), SyncResult::Accepted);
    let gain = ustry * (nav1 - NAV0) / SCALE;
    let fee = gain / 10;
    let treasury_value = t.vault.value_of(&t.shares().balance(&t.treasury));
    let reserve = t.vault.reward_info().reserve;
    let reserve_value = t.vault.value_of(&reserve);
    assert!(treasury_value <= fee / 2 && treasury_value >= fee / 2 - 10);
    assert!(reserve_value <= fee - fee / 2 && reserve_value >= fee / 2 - 10);
    // The reserve shares are held by the vault.
    assert!(t.shares().balance(&t.vault.address) >= reserve);
    // Holders keep 90 % of the gain.
    let user_gain = t.vault.value_of(&s) - before;
    assert!(
        (user_gain - (gain - fee)).abs() <= 100,
        "user gain {user_gain}"
    );
    t.check_invariants();
    t.check_rewards(&[u]);
}

#[test]
fn rewards_accrue_over_30_days_and_fully_vest_after_90() {
    let t = setup();
    let u = t.user(1_000 * ONE);
    t.vault.deposit(&u, &(1_000 * ONE), &0);
    let sponsor = t.fund(1_000 * ONE, 30);
    let i = t.vault.reward_info();
    assert!(i.active && i.budget > 0 && i.budget == i.sponsor_shares);
    assert_eq!(i.sponsor, Some(sponsor.clone()));
    assert_eq!(t.accrued(&u), 0);

    // u holds every user share, so it earns the whole stream.
    t.advance_days(15, 0);
    let half = t.accrued(&u);
    assert!(half <= i.budget / 2 && half >= i.budget / 2 - 10);
    t.check_rewards(core::slice::from_ref(&u));
    t.advance_days(15, 0);
    let full = t.accrued(&u);
    assert!(full <= i.budget && full >= i.budget - 10);
    // Nothing accrues after the end.
    t.advance_days(5, 0);
    assert_eq!(t.accrued(&u), full);
    assert!(!t.vault.reward_info().active);

    // Claim: everything goes into a 90-day linear schedule.
    assert_eq!(t.vault.claim_rewards(&u), full);
    let r = t.vault.user_rewards(&u);
    assert_eq!((r.accrued, r.vesting, r.vested), (0, full, 0));
    assert_eq!(r.vest_end, t.vault.now() + 90 * DAY);
    t.check_rewards(core::slice::from_ref(&u));

    t.advance_days(30, 0);
    let r = t.vault.user_rewards(&u);
    assert_eq!(r.vested, full / 3);
    let bal = t.shares().balance(&u);
    assert_eq!(t.vault.release(&u), full / 3);
    assert_eq!(t.shares().balance(&u), bal + full / 3);
    assert_eq!(t.vault.user_rewards(&u).vested, 0);
    t.check_rewards(core::slice::from_ref(&u));

    t.advance_days(60, 0);
    let r = t.vault.user_rewards(&u);
    assert_eq!((r.vested, r.unvested), (full - full / 3, 0));
    t.vault.release(&u);
    let r = t.vault.user_rewards(&u);
    assert_eq!((r.vesting, r.released), (0, full));
    assert_eq!(t.shares().balance(&u), bal + full);
    t.check_rewards(core::slice::from_ref(&u));

    // Closing returns the (rounding-sized) unspent budget to the sponsor.
    let back = t.vault.close_epoch();
    assert!((0..=10).contains(&back));
    assert_eq!(t.shares().balance(&sponsor), back);
    t.check_rewards(&[u, sponsor]);
    t.check_invariants();
}

#[test]
fn splitting_a_balance_over_accounts_earns_the_same() {
    let t = setup();
    let first = t.user(10_000 * ONE);
    t.vault.deposit(&first, &(10_000 * ONE), &0);

    // One account with 2x, versus two accounts with 1x each, versus one
    // account that deposits 2x and immediately splits by transfer.
    let a = t.user(2_000 * ONE);
    let b = t.user(1_000 * ONE);
    let c = t.user(1_000 * ONE);
    let d = t.user(2_000 * ONE);
    let e = Address::generate(&t.env);
    let sa = t.vault.deposit(&a, &(2_000 * ONE), &0);
    let sb = t.vault.deposit(&b, &(1_000 * ONE), &0);
    let sc = t.vault.deposit(&c, &(1_000 * ONE), &0);
    let sd = t.vault.deposit(&d, &(2_000 * ONE), &0);
    let sponsor = t.fund(1_000 * ONE, 30);
    t.shares().transfer(&d, &e, &(sd / 2));

    t.advance_days(10, 0);
    let ra = t.accrued(&a);
    let rbc = t.accrued(&b) + t.accrued(&c);
    let rde = t.accrued(&d) + t.accrued(&e);
    assert!(ra > 0);
    // Same reward per share (within a few units of rounding per account).
    let per_share_equal =
        |r1: i128, s1: i128, r2: i128, s2: i128| (r1 * s2 - r2 * s1).abs() <= 3 * s1.max(s2);
    assert!(
        per_share_equal(ra, sa, rbc, sb + sc),
        "split earns differently"
    );
    assert!(
        per_share_equal(ra, sa, rde, sd),
        "split by transfer earns differently"
    );
    t.check_rewards(&[first, a, b, c, d, e, sponsor]);
}

#[test]
fn checkpoints_on_transfer_and_deposit_track_balance_times_time() {
    let t = setup();
    let first = t.user(10_000 * ONE);
    t.vault.deposit(&first, &(10_000 * ONE), &0);
    // f and h both hold X for 10 days, then 2X for 10 days: f gets the
    // second X by transfer, h by a second deposit.
    let f = t.user(1_000 * ONE);
    let g = t.user(1_000 * ONE);
    let h = t.user(2_000 * ONE);
    let x = t.vault.deposit(&f, &(1_000 * ONE), &0);
    let gx = t.vault.deposit(&g, &(1_000 * ONE), &0);
    t.vault.deposit(&h, &(1_000 * ONE), &0);
    let sponsor = t.fund(1_000 * ONE, 30);
    t.advance_days(10, 0);
    t.shares().transfer(&g, &f, &gx);
    t.vault.deposit(&h, &(1_000 * ONE), &0);
    t.advance_days(10, 0);
    let (rf, rh) = (t.accrued(&f), t.accrued(&h));
    assert!(rf > 0 && (rf - rh).abs() <= rf / 100_000, "f {rf} h {rh}");
    // g gave away all its principal: its unclaimed rewards went to the reserve.
    assert_eq!(t.accrued(&g), 0);
    assert!(t.vault.reward_info().reserve > 0);
    let _ = x;
    t.check_rewards(&[first, f, g, h, sponsor]);
}

#[test]
fn vault_held_and_treasury_shares_earn_no_rewards() {
    let t = setup();
    let u = t.user(10_000 * ONE);
    let w = t.user(10_000 * ONE);
    t.vault.deposit(&u, &(10_000 * ONE), &0);
    let sw = t.vault.deposit(&w, &(10_000 * ONE), &0);
    // A performance fee: treasury shares and reserve shares now exist.
    t.advance_days(10, 350);
    assert!(t.shares().balance(&t.treasury) > 0);
    let fee_reserve = t.vault.reward_info().reserve;
    assert!(fee_reserve > 0);
    // w's shares go into the queue escrow (held by the vault).
    t.vault.request_withdraw(&w, &sw);
    assert_eq!(t.vault.queue_info().escrowed_shares, sw);

    t.fund(1_000 * ONE, 30);
    let i = t.vault.reward_info();
    // Budget = sponsor deposit + accumulated fee shares.
    assert_eq!(i.budget, i.sponsor_shares + fee_reserve);
    assert_eq!(i.reserve, 0);
    assert_eq!(i.user_supply, t.shares().balance(&u));

    t.advance_days(30, 0);
    // u holds the only user shares: it gets the whole budget, nothing leaks
    // to reserve, escrow, dead or treasury shares.
    let ru = t.accrued(&u);
    assert!(
        ru <= i.budget && ru >= i.budget - 10,
        "u {ru} budget {}",
        i.budget
    );
    assert_eq!(t.accrued(&w), 0);
    assert_eq!(t.accrued(&t.vault.address), 0);
    assert_eq!(t.accrued(&t.treasury), 0);
    t.check_rewards(&[u, w]);
    t.check_invariants();
}

#[test]
fn withdrawing_principal_forfeits_the_same_fraction_of_unvested_rewards() {
    let t = setup();
    let big = t.user(1_000_000 * ONE);
    t.vault.deposit(&big, &(1_000_000 * ONE), &0);
    let u = t.user(10_000 * ONE);
    t.vault.deposit(&u, &(10_000 * ONE), &0);
    t.fund(10_000 * ONE, 30);
    t.advance_days(10, 0);
    t.vault.claim_rewards(&u);
    t.advance_days(10, 0);

    let r0 = t.vault.user_rewards(&u);
    let res0 = t.vault.reward_info().reserve;
    let bal0 = t.shares().balance(&u);
    assert!(r0.unvested > 0 && r0.vested > 0 && r0.accrued > 0);

    // 40 % of the principal into the queue -> 40 % of the unvested (and of
    // the not yet claimed) rewards go back to the reserve, rounded up.
    let out = bal0 * 40 / 100;
    t.vault.request_withdraw(&u, &out);
    let r1 = t.vault.user_rewards(&u);
    let ceil = |x: i128| (x * out + bal0 - 1) / bal0;
    let (fu, fa) = (ceil(r0.unvested), ceil(r0.accrued));
    assert_eq!(r1.unvested, r0.unvested - fu);
    assert_eq!(r1.accrued, r0.accrued - fa);
    assert_eq!(r1.vested, r0.vested, "already vested rewards are kept");
    assert_eq!(t.vault.reward_info().reserve, res0 + fu + fa);
    assert!(fu * 100 >= r0.unvested * 40 && fu * 100 <= r0.unvested * 40 + 100);
    t.check_rewards(&[big.clone(), u.clone()]);

    // Instant exit: same rule.
    let bal1 = t.shares().balance(&u);
    let out2 = bal1 / 10;
    t.vault.withdraw_instant(&u, &out2, &0);
    let r2 = t.vault.user_rewards(&u);
    assert_eq!(
        r2.unvested,
        r1.unvested - (r1.unvested * out2 + bal1 - 1) / bal1
    );
    t.check_rewards(&[big.clone(), u.clone()]);

    // The rest of the schedule keeps vesting to the same end.
    t.advance_days(5, 0);
    assert!(t.vault.user_rewards(&u).vested > r2.vested);

    // Full exit forfeits everything still locked; vested stays releasable.
    let r3 = t.vault.user_rewards(&u);
    t.vault.request_withdraw(&u, &t.shares().balance(&u));
    let r4 = t.vault.user_rewards(&u);
    assert_eq!((r4.unvested, r4.accrued), (0, 0));
    assert_eq!(r4.vested, r3.vested);
    assert_eq!(t.vault.release(&u), r3.vested);
    t.check_rewards(&[big, u]);
    t.check_invariants();
}

#[test]
fn one_campaign_at_a_time_and_unspent_budget_returns_to_sponsor() {
    let t = setup();
    let sponsor = t.user(5_000 * ONE);
    assert_eq!(t.vault.try_close_epoch(), Err(Ok(err(VaultError::NoEpoch))));
    assert_eq!(
        t.vault.try_fund_epoch(&sponsor, &(1_000 * ONE), &60),
        Err(Ok(err(VaultError::InvalidDuration)))
    );
    // The sponsor's auth is required.
    t.env.mock_auths(&[]);
    assert!(t
        .vault
        .try_fund_epoch(&sponsor, &(1_000 * ONE), &(20 * DAY))
        .is_err());
    t.env.mock_all_auths();

    assert_eq!(t.vault.fund_epoch(&sponsor, &(1_000 * ONE), &(20 * DAY)), 0);
    assert_eq!(t.env.auths()[0].0, sponsor);
    assert_eq!(
        t.vault
            .try_fund_epoch(&sponsor, &(1_000 * ONE), &(20 * DAY)),
        Err(Ok(err(VaultError::EpochActive)))
    );
    assert_eq!(
        t.vault.try_close_epoch(),
        Err(Ok(err(VaultError::EpochNotEnded)))
    );

    // Nobody holds user shares for the first 10 days: that half is unspent.
    t.advance_days(10, 0);
    let u = t.user(1_000 * ONE);
    t.vault.deposit(&u, &(1_000 * ONE), &0);
    t.advance_days(10, 0);
    let i = t.vault.reward_info();
    assert!(!i.active && !i.closed);
    let ru = t.accrued(&u);
    assert!(ru <= i.budget / 2 && ru >= i.budget / 2 - 10);

    let back = t.vault.close_epoch();
    assert!(back >= i.budget / 2 - 10 && back <= i.budget - ru);
    assert_eq!(t.shares().balance(&sponsor), back);
    assert_eq!(t.accrued(&u), ru, "closing does not touch user rewards");
    assert_eq!(t.vault.try_close_epoch(), Err(Ok(err(VaultError::NoEpoch))));
    t.check_rewards(&[u.clone(), sponsor.clone()]);

    // Next campaign; an ended one is closed automatically when re-funding.
    assert_eq!(t.vault.fund_epoch(&sponsor, &(500 * ONE), &(5 * DAY)), 1);
    t.advance_days(6, 0);
    let held = t.shares().balance(&sponsor);
    assert_eq!(t.vault.fund_epoch(&sponsor, &(500 * ONE), &(5 * DAY)), 2);
    assert!(t.shares().balance(&sponsor) >= held);
    t.check_rewards(&[u, sponsor]);
    t.check_invariants();
}

#[test]
fn reward_invariants_hold_through_mixed_activity() {
    let t = setup();
    let users: std::vec::Vec<Address> = (0..4).map(|_| t.user(50_000 * ONE)).collect();
    for u in &users {
        t.vault.deposit(u, &(20_000 * ONE), &0);
    }
    let sponsor = t.fund(2_000 * ONE, 30);
    let mut all = users.clone();
    all.push(sponsor.clone());
    let step = |name: &str| {
        t.check_rewards(&all);
        t.check_invariants();
        let _ = name;
    };

    t.advance_days(3, 350);
    step("fee");
    t.vault.claim_rewards(&users[0]);
    step("claim");
    let s1 = t.shares().balance(&users[1]);
    t.shares().transfer(&users[1], &users[2], &(s1 / 3));
    step("transfer");
    t.advance_days(4, 350);
    t.vault
        .withdraw_instant(&users[3], &t.shares_worth(50 * ONE), &0);
    step("instant");
    let s2 = t.shares().balance(&users[2]);
    let id = t.vault.request_withdraw(&users[2], &(s2 / 4));
    step("request");
    t.advance_days(5, 350);
    t.vault.process_queue(&5);
    t.vault.claim(&id);
    step("queue");
    t.vault.claim_rewards(&users[0]);
    t.vault.claim_rewards(&users[2]);
    t.advance_days(10, 350);
    t.vault.release(&users[0]);
    t.vault.deposit(&users[3], &(1_000 * ONE), &0);
    step("release + deposit");
    t.shares().burn(&users[1], &(s1 / 10));
    step("burn");
    t.advance_days(10, 350);
    t.vault.close_epoch();
    step("close");

    // Second campaign: budget includes fees and forfeits from the first.
    let reserve = t.vault.reward_info().reserve;
    assert!(reserve > 0);
    StellarAssetClient::new(&t.env, &t.usdc).mint(&sponsor, &(500 * ONE));
    t.vault.fund_epoch(&sponsor, &(500 * ONE), &(10 * DAY));
    let i = t.vault.reward_info();
    assert_eq!(i.budget, i.sponsor_shares + reserve);
    step("fund 2");
    t.advance_days(12, 350);
    for u in &users {
        t.vault.claim_rewards(u);
    }
    step("claim all");
    t.advance_days(91, 0);
    for u in &users {
        t.vault.release(u);
    }
    t.vault.close_epoch();
    step("release all");
    let i = t.vault.reward_info();
    assert!(i.released_total > 0 && i.released_total <= i.funded_total);
}

// ---------------------------------------------------------------- buy_ustry

/// Whale deposit of 100k: ~92k in USTRY, buy cap 2 % = ~2k USDC a day.
fn setup_with_liquidity<'a>() -> (T<'a>, Address) {
    let t = setup();
    let whale = t.user(200_000 * ONE);
    t.vault.deposit(&whale, &(100_000 * ONE), &0);
    (t, whale)
}

#[test]
fn buy_price_is_nav_plus_15_bps() {
    let (t, _) = setup_with_liquidity();
    let info = t.vault.buy_info();
    assert_eq!(info.nav, NAV0);
    assert_eq!(info.spread_bps, 15);
    // 1.07 * 1.0015 = 1.071605
    assert_eq!(info.price, 10_716_050);
    assert!(info.open);

    let amount = 1_000 * ONE;
    // floor(1000 / 1.071605) = 933.1796697 USTRY
    let expected = amount * ONE / info.price;
    assert_eq!(expected, 9_331_796_697);
    assert_eq!(t.vault.preview_buy(&amount), expected);

    let buyer = t.user(amount);
    let book = t.vault.accounting();
    let out = t.vault.buy_ustry(&buyer, &amount, &expected);
    assert_eq!(out, expected);

    let ev = UstryBought {
        buyer: buyer.clone(),
        usdc_in: amount,
        ustry_out: out,
        price: info.price,
    }
    .to_xdr(&t.env, &t.vault.address);
    assert!(t
        .env
        .events()
        .all()
        .filter_by_contract(&t.vault.address)
        .events()
        .contains(&ev));

    // Buyer paid USDC, got USTRY; internal accounting followed.
    assert_eq!(t.usdc().balance(&buyer), 0);
    assert_eq!(t.ustry().balance(&buyer), out);
    let after = t.vault.accounting();
    assert_eq!(after.usdc, book.usdc + amount);
    assert_eq!(after.ustry, book.ustry - out);
    // Paid price >= NAV + 15 bps (rounding in the vault's favor).
    assert!(out * info.price <= amount * ONE);
    t.check_invariants();
}

#[test]
fn buying_never_lowers_the_share_price() {
    let (t, whale) = setup_with_liquidity();
    for amount in [ONE, 12_345_678, 500 * ONE, 1_234 * ONE] {
        let buyer = t.user(amount);
        let before = t.price();
        let ta = t.vault.total_assets();
        t.vault.buy_ustry(&buyer, &amount, &0);
        assert_price_not_lower(before, t.price());
        // The spread stays inside: total assets grow by ~15 bps of the amount.
        let gain = t.vault.total_assets() - ta;
        assert!(gain > 0);
        assert!(gain >= amount * 14 / 10_000 && gain <= amount * 15 / 10_000 + 1);
        t.check_invariants();
    }
    // Share holders exit with the gain: value of the whale's shares went up.
    let s = t.shares().balance(&whale);
    assert!(t.vault.value_of(&s) >= 99_999 * ONE);
}

#[test]
fn buy_is_blocked_when_paused_exit_only_or_nav_stale() {
    let (t, _) = setup_with_liquidity();
    let buyer = t.user(10_000 * ONE);

    // Paused.
    t.vault.pause();
    assert!(!t.vault.buy_info().open);
    assert_eq!(
        t.vault.try_buy_ustry(&buyer, &(10 * ONE), &0),
        Err(Ok(err(VaultError::Paused)))
    );
    t.vault.unpause();
    t.vault.buy_ustry(&buyer, &(10 * ONE), &0);

    // ExitOnly after a soft NAV drop.
    t.post_nav(10_600_000);
    assert_eq!(t.vault.sync_nav(), SyncResult::Accepted);
    assert_eq!(t.vault.mode(), Mode::ExitOnly);
    assert!(!t.vault.buy_info().open);
    assert_eq!(
        t.vault.try_buy_ustry(&buyer, &(10 * ONE), &0),
        Err(Ok(err(VaultError::ExitOnly)))
    );
    t.vault.resume();
    t.vault.buy_ustry(&buyer, &(10 * ONE), &0);

    // Stale NAV.
    t.wait_days(2);
    assert!(!t.vault.nav_info().fresh);
    assert!(!t.vault.buy_info().open);
    assert_eq!(
        t.vault.try_buy_ustry(&buyer, &(10 * ONE), &0),
        Err(Ok(err(VaultError::StaleNav)))
    );
    t.next_day();
    t.vault.buy_ustry(&buyer, &(10 * ONE), &0);
    t.check_invariants();
}

#[test]
fn buy_rejects_small_amounts_slippage_and_refused_oracle_price() {
    let (t, _) = setup_with_liquidity();
    let buyer = t.user(10_000 * ONE);

    assert_eq!(
        t.vault.try_buy_ustry(&buyer, &(ONE - 1), &0),
        Err(Ok(err(VaultError::BelowMinBuy)))
    );
    let quote = t.vault.preview_buy(&(100 * ONE));
    assert_eq!(
        t.vault.try_buy_ustry(&buyer, &(100 * ONE), &(quote + 1)),
        Err(Ok(err(VaultError::Slippage)))
    );
    assert_eq!(t.vault.buy_ustry(&buyer, &(100 * ONE), &quote), quote);

    // Attack: the oracle shows 1.31, the vault refuses it. Selling at
    // 1.0716 now would let the buyer redeem at the issuer for 1.31.
    t.post_nav(13_100_000);
    assert_eq!(t.vault.sync_nav(), SyncResult::Rejected);
    assert!(!t.vault.buy_info().open);
    assert_eq!(
        t.vault.try_buy_ustry(&buyer, &(100 * ONE), &0),
        Err(Ok(err(VaultError::NavPending)))
    );
    // Back to the accepted value: buying works again.
    t.post_nav(NAV0);
    assert_eq!(t.vault.sync_nav(), SyncResult::Accepted);
    t.vault.buy_ustry(&buyer, &(100 * ONE), &0);
    t.check_invariants();
}

#[test]
fn buy_fails_when_the_vault_has_too_little_ustry() {
    let (t, _) = setup_with_liquidity();
    let buyer = t.user(200_000 * ONE);
    // Buy the full daily cap (2 %) every day, with no rebalance in between,
    // until the rest of the USTRY is worth less than one day's cap.
    let mut cap = t.vault.buy_info().remaining_today;
    while t.vault.preview_buy(&cap) <= t.vault.accounting().ustry {
        t.vault.buy_ustry(&buyer, &cap, &0);
        t.next_day();
        cap = t.vault.buy_info().remaining_today;
    }

    let (balance, stats) = (t.usdc().balance(&buyer), t.vault.usage_stats());
    assert!(stats.buys > 40);
    assert_eq!(
        t.vault.try_buy_ustry(&buyer, &cap, &0),
        Err(Ok(err(VaultError::InsufficientUstry)))
    );
    // Nothing moved.
    assert_eq!(t.usdc().balance(&buyer), balance);
    assert_eq!(t.vault.usage_stats(), stats);
}

#[test]
fn buy_daily_cap_is_separate_from_the_instant_exit_cap() {
    let (t, whale) = setup_with_liquidity();
    let buyer = t.user(10_000 * ONE);

    // An instant exit does not touch the buy counter.
    let exit = t
        .vault
        .withdraw_instant(&whale, &t.shares_worth(300 * ONE), &0);
    let exit_used = t.vault.buffer_info().used_today;
    assert_eq!(exit_used, exit);
    assert_eq!(t.vault.buy_info().used_today, 0);

    // 2 % of total assets.
    let info = t.vault.buy_info();
    assert_eq!(info.daily_cap, t.vault.total_assets() * 200 / 10_000);
    assert_eq!(info.remaining_today, info.daily_cap);

    // Use the whole buy cap; the exit counter does not move.
    t.vault.buy_ustry(&buyer, &(1_000 * ONE), &0);
    let rest = t.vault.buy_info().remaining_today;
    t.vault.buy_ustry(&buyer, &rest, &0);
    let info = t.vault.buy_info();
    assert_eq!(info.used_today, 1_000 * ONE + rest);
    assert!(info.remaining_today < ONE);
    assert!(!info.open);
    assert_eq!(t.vault.buffer_info().used_today, exit_used);
    assert_eq!(
        t.vault.try_buy_ustry(&buyer, &ONE, &0),
        Err(Ok(err(VaultError::BuyCapExceeded)))
    );
    t.check_invariants();

    // Instant exits still have their own room today.
    t.vault
        .withdraw_instant(&whale, &t.shares_worth(100 * ONE), &0);
    assert!(t.vault.buffer_info().used_today > exit_used);
    assert_eq!(t.vault.buy_info().used_today, 1_000 * ONE + rest);

    // Next day the buy counter resets.
    t.next_day();
    assert_eq!(t.vault.buy_info().used_today, 0);
    t.vault.buy_ustry(&buyer, &(500 * ONE), &0);
    t.check_invariants();
}

#[test]
fn usage_counters_count_buys_volume_and_distinct_buyers() {
    let (t, _) = setup_with_liquidity();
    assert_eq!(t.vault.usage_stats(), UsageStats::default());
    let a = t.user(1_000 * ONE);
    let b = t.user(1_000 * ONE);

    let o1 = t.vault.buy_ustry(&a, &(50 * ONE), &0);
    let s = t.vault.usage_stats();
    assert_eq!((s.buys, s.unique_buyers), (1, 1));
    assert_eq!((s.usdc_volume, s.ustry_volume), (50 * ONE, o1));

    // Same buyer again: buys up, distinct buyers unchanged.
    let o2 = t.vault.buy_ustry(&a, &(20 * ONE), &0);
    let s = t.vault.usage_stats();
    assert_eq!((s.buys, s.unique_buyers), (2, 1));
    assert_eq!((s.usdc_volume, s.ustry_volume), (70 * ONE, o1 + o2));

    // New buyer.
    let o3 = t.vault.buy_ustry(&b, &(5 * ONE), &0);
    let s = t.vault.usage_stats();
    assert_eq!(
        s,
        UsageStats {
            buys: 3,
            usdc_volume: 75 * ONE,
            ustry_volume: o1 + o2 + o3,
            unique_buyers: 2,
        }
    );
    assert_eq!(t.vault.buyer_purchases(&a), 2);
    assert_eq!(t.vault.buyer_purchases(&b), 1);
    assert_eq!(t.vault.buyer_purchases(&t.admin), 0);

    // A failed purchase counts nothing.
    let _ = t.vault.try_buy_ustry(&b, &(ONE - 1), &0);
    assert_eq!(t.vault.usage_stats().buys, 3);
}

#[test]
fn buy_ustry_needs_the_buyers_authorization() {
    let (t, _) = setup_with_liquidity();
    let buyer = t.user(100 * ONE);
    t.vault.buy_ustry(&buyer, &(10 * ONE), &0);
    assert_eq!(t.env.auths()[0].0, buyer);

    // Someone else cannot spend the buyer's USDC.
    let stranger = Address::generate(&t.env);
    t.env.mock_auths(&[MockAuth {
        address: &stranger,
        invoke: &MockAuthInvoke {
            contract: &t.vault.address,
            fn_name: "buy_ustry",
            args: (buyer.clone(), 10 * ONE, 0_i128).into_val(&t.env),
            sub_invokes: &[],
        },
    }]);
    assert!(t.vault.try_buy_ustry(&buyer, &(10 * ONE), &0).is_err());
}

// ---------------------------------------------------------------- unsynced NAV
// Regression tests: the oracle already publishes a new NAV, nobody called
// `sync_nav`, and a user tries to act at the old price.

/// 100,000 USDC vault: `rest` holds 95,000, `b` holds 5,000 (all its shares returned).
fn setup_front_run<'a>() -> (T<'a>, i128, Address, i128) {
    let t = setup();
    let rest = t.user(95_000 * ONE);
    let b = t.user(5_000 * ONE);
    let s_rest = t.vault.deposit(&rest, &(95_000 * ONE), &0);
    let s_b = t.vault.deposit(&b, &(5_000 * ONE), &0);
    (t, s_rest, b, s_b)
}

/// Value of a `usdc` position (8 % buffer, 92 % USTRY) after the NAV fell by `drop_bps`.
fn after_drop(usdc: i128, drop_bps: i128) -> i128 {
    usdc - usdc * 92 / 100 * drop_bps / 10_000
}

/// Scenario (a): -4 % is published but not synced. Leaving through the queue
/// must not push the loss onto the other holders.
#[test]
fn unsynced_soft_drop_cannot_be_front_run_through_the_queue() {
    let (t, s_rest, b, s_b) = setup_front_run();
    t.post_nav(NAV0 * 96 / 100);

    let id = t.vault.request_withdraw(&b, &s_b);
    assert_eq!(t.vault.process_queue(&10), 1);
    let paid = t.vault.claim(&id);
    assert!(
        paid <= after_drop(5_000 * ONE, 400) + ONE,
        "B left with {paid}: the -4 % loss stayed with the others"
    );

    // The request synced the vault, and the others lost only their own part.
    assert_eq!(t.vault.nav_info().nav, NAV0 * 96 / 100);
    assert_eq!(t.vault.mode(), Mode::ExitOnly);
    assert!(t.vault.value_of(&s_rest) >= after_drop(95_000 * ONE, 400) - ONE);
    t.check_invariants();
}

/// Scenario (b): -10 % is refused by the guards and waits for the guardian.
/// The queue stays open but pays at the lower of the two NAVs.
#[test]
fn rejected_hard_drop_cannot_be_front_run_through_the_queue() {
    let (t, s_rest, b, s_b) = setup_front_run();
    t.post_nav(NAV0 * 90 / 100);

    let id = t.vault.request_withdraw(&b, &s_b);
    assert_eq!(t.vault.process_queue(&10), 1);
    let paid = t.vault.claim(&id);
    assert!(
        paid <= after_drop(5_000 * ONE, 1_000) + ONE,
        "B left with {paid}: the -10 % loss stayed with the others"
    );
    assert_eq!(t.vault.nav_info().nav, NAV0, "still refused");

    // Once the guardian accepts the drop, the others lost only their own part.
    t.vault.guardian_accept_nav();
    assert!(t.vault.value_of(&s_rest) >= after_drop(95_000 * ONE, 1_000) - ONE);
    t.check_invariants();
}

/// Scenario (b), request made before the drop: settlement uses the lower NAV too.
#[test]
fn request_before_a_rejected_drop_settles_at_the_lower_nav() {
    let (t, s_rest, b, s_b) = setup_front_run();
    let id = t.vault.request_withdraw(&b, &s_b);
    t.post_nav(NAV0 * 90 / 100);

    assert_eq!(t.vault.process_queue(&10), 1);
    let paid = t.vault.claim(&id);
    assert!(
        paid <= after_drop(5_000 * ONE, 1_000) + ONE,
        "B left with {paid}"
    );
    t.vault.guardian_accept_nav();
    assert!(t.vault.value_of(&s_rest) >= after_drop(95_000 * ONE, 1_000) - ONE);
    t.check_invariants();
}

/// Scenario (c): a rise is published but not synced. Deposit, sync, leave
/// through the free queue: there must be no risk-free profit.
#[test]
fn unsynced_rise_cannot_be_captured_by_deposit_and_queue_exit() {
    let t = setup();
    let rest = t.user(50_000 * ONE);
    t.vault.deposit(&rest, &(50_000 * ONE), &0);
    let a = t.user(50_000 * ONE);

    // One day later the issuer publishes +4 bps (inside the 5 bps/day limit).
    t.post_nav_after(DAY, NAV0 + NAV0 * 4 / 10_000);
    let s = t.vault.deposit(&a, &(50_000 * ONE), &0);
    t.vault.sync_nav();
    assert_eq!(t.vault.nav_info().nav, NAV0 + NAV0 * 4 / 10_000);
    let id = t.vault.request_withdraw(&a, &s);
    assert_eq!(t.vault.process_queue(&10), 1);
    t.vault.claim(&id);

    let end = t.usdc().balance(&a);
    assert!(
        end <= 50_000 * ONE,
        "risk-free profit of {} stroops",
        end - 50_000 * ONE
    );
    t.check_invariants();
}

/// While a refused NAV (up or down) is on the oracle, everything that trades
/// at the accepted price stops; the queue and claims stay open.
#[test]
fn refused_nav_blocks_trading_actions_but_never_the_queue() {
    for nav in [13_100_000, NAV0 * 90 / 100] {
        let (t, _, b, s_b) = setup_front_run();
        let extra = t.user(1_000 * ONE);
        t.post_nav(nav);
        let pending = Err(Ok(err(VaultError::NavPending)));
        assert_eq!(t.vault.try_deposit(&extra, &(100 * ONE), &0), pending);
        assert_eq!(t.vault.try_buy_ustry(&extra, &(100 * ONE), &0), pending);
        assert_eq!(
            t.vault.try_withdraw_instant(&b, &(s_b / 1_000), &0),
            pending
        );
        assert_eq!(
            t.vault.try_fund_epoch(&extra, &(100 * ONE), &DAY).err(),
            Some(Ok(err(VaultError::NavPending)))
        );

        // The queue is open, priced at min(accepted, oracle).
        let id = t.vault.request_withdraw(&b, &(s_b / 10));
        assert_eq!(t.vault.process_queue(&10), 1);
        let fair = 500 * ONE * nav.min(NAV0) / NAV0;
        assert!(t.vault.claim(&id) >= fair - ONE);

        // The issuer corrects itself: everything works again, no manual sync.
        t.post_nav(NAV0);
        t.vault.deposit(&extra, &(100 * ONE), &0);
        t.vault.buy_ustry(&extra, &(100 * ONE), &0);
        t.vault.withdraw_instant(&b, &(s_b / 1_000), &0);
        t.check_invariants();
    }
}

// ---------------------------------------------------------------- randomized invariants

/// xorshift64* PRNG: deterministic per seed, no extra dependency.
struct Rng(u64);

impl Rng {
    fn new(seed: u64) -> Self {
        Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1)
    }
    fn next(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.0 = x;
        x.wrapping_mul(0x2545_F491_4F6C_DD1D)
    }
    /// Uniform in lo..=hi.
    fn range(&mut self, lo: i128, hi: i128) -> i128 {
        lo + (self.next() % (hi - lo + 1) as u64) as i128
    }
    fn pick<T: Copy>(&mut self, items: &[T]) -> T {
        items[(self.next() % items.len() as u64) as usize]
    }
}

#[derive(Clone, Copy, Debug)]
enum Act {
    Deposit,
    WithdrawInstant,
    RequestWithdraw,
    ProcessQueue,
    Claim,
    ClaimRewards,
    Release,
    BuyUstry,
    AdvanceDays,
    SoftDrop,
    FundEpoch,
    TogglePause,
    UnsyncedNav,
}

/// Weighted: user actions are common, NAV drops and pauses are rare.
const ACTS: [Act; 24] = [
    Act::Deposit,
    Act::Deposit,
    Act::Deposit,
    Act::WithdrawInstant,
    Act::WithdrawInstant,
    Act::RequestWithdraw,
    Act::RequestWithdraw,
    Act::ProcessQueue,
    Act::ProcessQueue,
    Act::Claim,
    Act::Claim,
    Act::ClaimRewards,
    Act::ClaimRewards,
    Act::Release,
    Act::BuyUstry,
    Act::BuyUstry,
    Act::AdvanceDays,
    Act::AdvanceDays,
    Act::SoftDrop,
    Act::FundEpoch,
    Act::TogglePause,
    Act::UnsyncedNav,
    Act::UnsyncedNav,
    Act::UnsyncedNav,
];

const SEEDS: u64 = 20;
const STEPS: usize = 60;

/// Oracle NAV moves `days` forward at `apr_bps`; the vault syncs (any outcome).
fn move_clock(t: &T, days: u32, apr_bps: u32) {
    #[cfg(feature = "demo")]
    t.ef.demo_advance(&days, &apr_bps);
    #[cfg(not(feature = "demo"))]
    {
        let ts = t.env.ledger().timestamp() + days as u64 * DAY;
        t.env.ledger().set_timestamp(ts);
        let n = t.ef.nav().nav;
        t.ef.set_nav(
            &(n + n * apr_bps as i128 * days as i128 / (10_000 * 365)),
            &ts,
        );
    }
    let _ = t.vault.sync_nav();
}

/// One seed: 4 savers, an outside buyer and sponsors take `STEPS` random
/// actions. Expected refusals (caps, stale NAV, ExitOnly, Paused, nothing to
/// claim ...) are tried with `try_` and skipped; every step is followed by
/// the invariant checks. `at` records the step for the failure message.
/// `ok[act]` counts the actions that went through (not refused).
fn run_random(seed: u64, at: &core::cell::Cell<(usize, Act)>, ok: &mut [u32; 13]) {
    let t = setup();
    t.env.cost_estimate().budget().reset_unlimited();
    let mut rng = Rng::new(seed);
    let users: std::vec::Vec<Address> = (0..4).map(|_| t.user(1_000_000 * ONE)).collect();
    let buyer = t.user(1_000_000 * ONE);
    let mut holders = users.clone();
    let mut open: std::vec::Vec<u64> = std::vec::Vec::new();
    let mut claimed: std::vec::Vec<u64> = std::vec::Vec::new();

    // Start with liquidity so exits, the queue and buy_ustry have something to work on.
    for u in &users {
        t.vault.deposit(u, &(rng.range(1_000, 20_000) * ONE), &0);
    }
    t.check_invariants();

    for step in 0..STEPS {
        let act = rng.pick(&ACTS);
        at.set((step, act));
        let u = users[rng.range(0, 3) as usize].clone();
        let bal = t.shares().balance(&u);
        let paused = t.vault.paused();
        let before = t.price();
        let nav_before = t.vault.nav_info();
        let fair_before = t.price_at(nav_before.oracle_nav);
        // Actions that move the NAV may move the price; all others must not lower it.
        let mut nav_moves = false;
        let mut went = true;

        match act {
            Act::Deposit => {
                // 1 in 10 is below the 1 USDC minimum and must be refused.
                let amt = if rng.range(0, 9) == 0 {
                    rng.range(1, ONE - 1)
                } else {
                    rng.range(ONE, 5_000 * ONE)
                };
                let r = t.vault.try_deposit(&u, &amt, &0);
                went = r.is_ok();
                if amt < ONE {
                    assert!(r.is_err(), "deposit below minimum accepted");
                }
            }
            Act::WithdrawInstant => {
                // $1-150: inside the per-user daily cap most of the time.
                let s = t.shares_worth(rng.range(ONE, 150 * ONE)).min(bal);
                went = s > 0 && t.vault.try_withdraw_instant(&u, &s, &0).is_ok();
            }
            Act::RequestWithdraw => {
                let s = bal * rng.range(5, 40) / 100;
                went = false;
                if s > 0 {
                    let r = t.vault.try_request_withdraw(&u, &s);
                    went = r.is_ok();
                    if let Ok(Ok(id)) = r {
                        open.push(id);
                    }
                    // Invariant 8: pause never blocks the queue.
                    if paused {
                        assert_ne!(
                            r.err(),
                            Some(Ok(err(VaultError::Paused))),
                            "pause blocked request_withdraw"
                        );
                    }
                }
            }
            Act::ProcessQueue => {
                let r = t.vault.try_process_queue(&(rng.range(1, 5) as u32));
                went = matches!(r, Ok(Ok(n)) if n > 0);
                if paused {
                    assert_ne!(
                        r.err(),
                        Some(Ok(err(VaultError::Paused))),
                        "pause blocked process_queue"
                    );
                }
            }
            Act::Claim => {
                went = false;
                if !open.is_empty() {
                    let i = rng.range(0, open.len() as i128 - 1) as usize;
                    let id = open[i];
                    let r = t.vault.try_claim(&id);
                    if paused {
                        assert_ne!(
                            r.err(),
                            Some(Ok(err(VaultError::Paused))),
                            "pause blocked claim"
                        );
                    }
                    if r.is_ok() {
                        went = true;
                        open.swap_remove(i);
                        claimed.push(id);
                        // Invariant 6: each item is claimed once.
                        assert!(
                            t.vault.try_claim(&id).is_err(),
                            "request {id} claimed twice"
                        );
                    }
                }
            }
            Act::ClaimRewards => {
                went = matches!(t.vault.try_claim_rewards(&u), Ok(Ok(x)) if x > 0);
            }
            Act::Release => {
                // Prefer a saver with a vesting schedule, else the random one.
                let v = users
                    .iter()
                    .find(|h| t.vault.user_rewards(h).vested > 0)
                    .cloned()
                    .unwrap_or(u.clone());
                went = matches!(t.vault.try_release(&v), Ok(Ok(x)) if x > 0);
            }
            Act::BuyUstry => {
                let amt = rng.range(ONE / 2, 300 * ONE);
                went = t.vault.try_buy_ustry(&buyer, &amt, &0).is_ok();
            }
            Act::AdvanceDays => {
                nav_moves = true;
                // The issuer first corrects a NAV the vault refused, so a seed
                // does not stay blocked for the rest of its run.
                let _ = t.vault.sync_nav();
                let n = t.vault.nav_info();
                if n.oracle_nav != n.nav {
                    t.post_nav(n.nav);
                }
                move_clock(&t, rng.range(1, 7) as u32, 350);
                // Re-open deposits after a drop now and then (admin), so a seed
                // does not stay ExitOnly for the rest of its run.
                if t.vault.mode() == Mode::ExitOnly && rng.range(0, 1) == 0 {
                    t.vault.resume();
                }
            }
            Act::SoftDrop => {
                nav_moves = true;
                // 0.1 % to 2 %: below or above the 0.5 % ExitOnly threshold, never a hard drop.
                let n = t.vault.nav_info().nav;
                t.post_nav(n - n * rng.range(10, 200) / 10_000);
                let _ = t.vault.sync_nav();
            }
            Act::FundEpoch => {
                let i = t.vault.reward_info();
                if !i.closed && i.sponsor.is_some() && t.vault.now() >= i.end {
                    t.vault.close_epoch();
                }
                let amt = rng.range(100, 2_000) * ONE;
                let sponsor = t.user(amt);
                holders.push(sponsor.clone()); // gets shares back when its campaign closes
                went = t
                    .vault
                    .try_fund_epoch(&sponsor, &amt, &(rng.range(1, 30) as u64 * DAY))
                    .is_ok();
            }
            Act::TogglePause => {
                if paused {
                    t.vault.unpause();
                } else {
                    t.vault.pause();
                }
            }
            Act::UnsyncedNav => {
                // The oracle publishes a new NAV and nobody calls `sync_nav`:
                // the next user action meets it first.
                nav_moves = true;
                let n = t.vault.nav_info().nav;
                match rng.range(0, 3) {
                    // a rise and a drop the guards accept
                    0 => t.post_nav_after(DAY, n + n * rng.range(1, 4) / 10_000),
                    1 => t.post_nav(n - n * rng.range(10, 400) / 10_000),
                    // a hard drop and a jump they refuse
                    2 => t.post_nav(n - n * rng.range(600, 1_200) / 10_000),
                    _ => t.post_nav(n + n * rng.range(500, 2_000) / 10_000),
                }
            }
        }

        if went {
            ok[act as usize] += 1;
        }
        t.check_invariants();
        t.check_rewards(&holders);
        // Invariant 5: per-user daily exits stay within the user cap.
        for h in &users {
            assert!(t.vault.user_remaining_today(h) >= 0);
        }
        // Invariant 3: user actions never lower the share price at an unchanged NAV.
        // An action may sync a waiting NAV first. If it accepted a rise, the
        // holders keep at least the old price (the performance fee takes 10 % of
        // the gain). Otherwise the price at the NAV the oracle publishes must not
        // drop either: nobody acts at an outdated price at the holders' expense.
        if !nav_moves {
            let nav_after = t.vault.nav_info().nav;
            if nav_after >= nav_before.nav {
                assert_price_not_lower(before, t.price());
            }
            if nav_after <= nav_before.nav {
                assert_price_not_lower(fair_before, t.price_at(nav_before.oracle_nav));
            }
        }
    }
    let _ = claimed;
}

#[test]
fn randomized_actions_keep_invariants() {
    let started = std::time::Instant::now();
    let mut ok = [0u32; 13];
    for seed in 1..=SEEDS {
        let at = core::cell::Cell::new((0usize, Act::Deposit));
        let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            run_random(seed, &at, &mut ok)
        }));
        if let Err(e) = r {
            let msg = e
                .downcast_ref::<std::string::String>()
                .cloned()
                .or_else(|| {
                    e.downcast_ref::<&str>()
                        .map(|s| std::string::String::from(*s))
                })
                .unwrap_or_default();
            let (step, act) = at.get();
            panic!("randomized test failed: seed {seed}, step {step} ({act:?}): {msg}");
        }
    }
    std::println!(
        "randomized: {SEEDS} seeds x {STEPS} steps in {:?}",
        started.elapsed()
    );
    std::println!("went through (not refused): {ok:?}");
    // Every kind of action must really run somewhere, or the test proves little.
    for (i, n) in ok.iter().enumerate() {
        assert!(*n > 0, "action #{i} never went through in any seed");
    }
}
