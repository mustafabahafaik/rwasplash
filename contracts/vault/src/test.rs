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
    /// Oracle publishes `nav` a minute from now (stamped with the oracle clock).
    fn post_nav(&self, nav: i128) {
        let t = self.env.ledger().timestamp() + 60;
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
            treasury,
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
    // a deposit stays in the buffer instead of buying USTRY at 1.31.
    let ustry_before = t.vault.accounting().ustry;
    t.vault.deposit(&u, &(500 * ONE), &0);
    assert_eq!(t.vault.accounting().ustry, ustry_before);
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
    assert_eq!((q.pending_count, q.pending_usdc, q.escrowed_shares), (1, value, sa / 2));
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

    // Oracle publishes a NAV the vault has not accepted yet: no redemptions,
    // so id 0 cannot be paid, and id 1 must wait behind it.
    t.post_nav(NAV0 + 2);
    assert_eq!(t.vault.process_queue(&10), 0);
    assert_eq!(t.vault.queue_info().head, 0);
    assert_eq!(t.vault.withdraw_request(&id1).status, RequestStatus::Pending);
    t.check_invariants();

    // Once the NAV is accepted, USTRY is redeemed and both settle in order.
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
    assert_eq!(t.env.auths()[0].0, a, "claim must be authorized by the owner");
    assert_eq!(t.usdc().balance(&a), usdc_before + r.payout);
    assert_eq!(t.vault.withdraw_request(&id).status, RequestStatus::Claimed);
    assert_eq!(t.vault.queue_info().reserved_usdc, 0);
    assert_eq!(t.vault.user_requests(&a).len(), 0);

    assert_eq!(t.vault.try_claim(&id), Err(Ok(err(VaultError::AlreadyClaimed))));
    assert_eq!(t.vault.try_claim(&99), Err(Ok(err(VaultError::RequestNotFound))));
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
    assert!(r.payout < at_request, "NAV fell: the lower settlement value is paid");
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
    assert!(r.payout <= at_request && r.payout >= at_request - 1, "request-time value is paid");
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
    assert_eq!(t.env.auths()[0].0, t.guardian, "pause must be authorized by the guardian");
    assert!(t.vault.paused());
    assert!(t.vault.queue_info().paused);

    // Deposits and instant exits stop...
    assert_eq!(t.vault.try_deposit(&a, &(10 * ONE), &0), Err(Ok(err(VaultError::Paused))));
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
    assert_eq!(t.vault.try_request_withdraw(&a, &0), Err(Ok(err(VaultError::InvalidAmount))));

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
    t.vault.withdraw_instant(&users[0], &t.shares_worth(5 * ONE), &0);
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
    assert_eq!((q.pending_usdc, q.reserved_usdc, q.escrowed_shares), (0, 0, 0));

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
