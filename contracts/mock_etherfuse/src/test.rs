#![cfg(test)]
extern crate std;

use super::*;
use soroban_sdk::{
    testutils::{Address as _, Ledger},
    token::{StellarAssetClient, TokenClient},
    Address, Env,
};

/// Our contract functions panic with `Error` instead of returning `Result`,
/// so `try_*` calls surface it as a `soroban_sdk::Error`. Convert for asserts.
fn err(e: Error) -> soroban_sdk::Error {
    e.into()
}

/// 1.0 token with 7 decimals.
const ONE: i128 = 10_000_000;
const START: u64 = 1_000_000;

struct Ids {
    updater: Address,
    user: Address,
    usdc: Address,
    ustry: Address,
    ef: Address,
}

fn setup(env: &Env) -> Ids {
    env.mock_all_auths();
    env.ledger().set_timestamp(START);

    let admin = Address::generate(env);
    let updater = Address::generate(env);
    let user = Address::generate(env);

    let usdc = env
        .register_stellar_asset_contract_v2(Address::generate(env))
        .address();
    let ustry = env
        .register_stellar_asset_contract_v2(Address::generate(env))
        .address();

    // NAV 1.07
    let ef = env.register(
        MockEtherfuse,
        (
            admin.clone(),
            updater.clone(),
            usdc.clone(),
            ustry.clone(),
            107 * ONE / 100,
        ),
    );

    // The mock must be able to mint USTRY.
    StellarAssetClient::new(env, &ustry).set_admin(&ef);
    // User gets 1,000 USDC; the mock gets a 1,000,000 USDC redemption reserve.
    StellarAssetClient::new(env, &usdc).mint(&user, &(1_000 * ONE));
    StellarAssetClient::new(env, &usdc).mint(&ef, &(1_000_000 * ONE));

    Ids {
        updater,
        user,
        usdc,
        ustry,
        ef,
    }
}

#[test]
fn subscribe_mints_at_nav() {
    let env = Env::default();
    let ids = setup(&env);
    let ef = MockEtherfuseClient::new(&env, &ids.ef);

    // 107 USDC at NAV 1.07 -> 100 USTRY
    assert_eq!(ef.preview_subscribe(&(107 * ONE)), 100 * ONE);
    let minted = ef.subscribe(&ids.user, &(107 * ONE));
    assert_eq!(minted, 100 * ONE);

    assert_eq!(
        TokenClient::new(&env, &ids.ustry).balance(&ids.user),
        100 * ONE
    );
    assert_eq!(
        TokenClient::new(&env, &ids.usdc).balance(&ids.user),
        893 * ONE
    );
}

#[test]
fn redeem_pays_at_new_nav() {
    let env = Env::default();
    let ids = setup(&env);
    let ef = MockEtherfuseClient::new(&env, &ids.ef);

    ef.subscribe(&ids.user, &(107 * ONE));

    // One day later the updater publishes NAV 1.08.
    env.ledger().set_timestamp(START + DAY);
    ef.set_nav(&(108 * ONE / 100), &(START + DAY));
    assert_eq!(ef.nav().nav, 108 * ONE / 100);

    let paid = ef.redeem(&ids.user, &(100 * ONE));
    assert_eq!(paid, 108 * ONE);
    assert_eq!(TokenClient::new(&env, &ids.ustry).balance(&ids.user), 0);
    assert_eq!(
        TokenClient::new(&env, &ids.usdc).balance(&ids.user),
        1_001 * ONE
    );
}

#[test]
fn set_nav_rejects_old_or_future_timestamps() {
    let env = Env::default();
    let ids = setup(&env);
    let ef = MockEtherfuseClient::new(&env, &ids.ef);
    let _ = &ids.updater;

    // Same timestamp as the current NAV -> rejected.
    assert_eq!(
        ef.try_set_nav(&(108 * ONE / 100), &START),
        Err(Ok(err(Error::BadTimestamp)))
    );
    // Future timestamp -> rejected.
    assert_eq!(
        ef.try_set_nav(&(108 * ONE / 100), &(START + 10)),
        Err(Ok(err(Error::BadTimestamp)))
    );
    // Non-positive NAV -> rejected.
    env.ledger().set_timestamp(START + 10);
    assert_eq!(
        ef.try_set_nav(&0, &(START + 10)),
        Err(Ok(err(Error::InvalidNav)))
    );
}

#[test]
fn mock_accepts_any_positive_nav_on_purpose() {
    // The vault, not the mock, must reject absurd jumps (demo attack scene).
    let env = Env::default();
    let ids = setup(&env);
    let ef = MockEtherfuseClient::new(&env, &ids.ef);

    env.ledger().set_timestamp(START + 60);
    ef.set_nav(&(131 * ONE / 100), &(START + 60));
    assert_eq!(ef.nav().nav, 131 * ONE / 100);
}

#[test]
fn rejects_zero_and_unfunded() {
    let env = Env::default();
    let ids = setup(&env);
    let ef = MockEtherfuseClient::new(&env, &ids.ef);

    assert_eq!(
        ef.try_subscribe(&ids.user, &0),
        Err(Ok(err(Error::InvalidAmount)))
    );
    assert_eq!(
        ef.try_redeem(&ids.user, &0),
        Err(Ok(err(Error::InvalidAmount)))
    );
    // 1 stroop of USDC at NAV 1.07 rounds down to 0 USTRY.
    assert_eq!(
        ef.try_subscribe(&ids.user, &1),
        Err(Ok(err(Error::ZeroOutput)))
    );
}

#[cfg(feature = "demo")]
#[test]
fn demo_advance_moves_clock_and_accrues_nav() {
    let env = Env::default();
    let ids = setup(&env);
    let ef = MockEtherfuseClient::new(&env, &ids.ef);

    let before = ef.nav().nav;
    let after = ef.demo_advance(&30, &350); // +30 days at 3.50% APR
    assert_eq!(ef.now(), START + 30 * DAY);
    assert_eq!(after.as_of, START + 30 * DAY);
    // 1.07 * 0.035 * 30 / 365 = 0.0030780... -> 10_730_780 (floor)
    assert_eq!(after.nav, before + before * 350 * 30 / (10_000 * 365));
    assert!(after.nav > before);
}
