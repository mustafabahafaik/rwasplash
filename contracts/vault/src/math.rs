//! All vault arithmetic. Checked everywhere; products that overflow i128 are
//! retried in I256. Every caller picks the rounding direction that favors the
//! vault (floor for what leaves it, ceil for what it charges).

use crate::config::{BPS, CONFIG, SCALE};
use crate::errors::VaultError;
use soroban_sdk::{panic_with_error, Env, I256};

fn overflow(e: &Env) -> ! {
    panic_with_error!(e, VaultError::MathOverflow)
}

fn check_inputs(e: &Env, a: i128, b: i128, d: i128) {
    if a < 0 || b < 0 || d <= 0 {
        overflow(e);
    }
}

/// floor(a * b / d), a, b >= 0, d > 0.
pub fn mul_div_floor(e: &Env, a: i128, b: i128, d: i128) -> i128 {
    check_inputs(e, a, b, d);
    match a.checked_mul(b) {
        Some(p) => p / d,
        None => {
            let p = I256::from_i128(e, a).mul(&I256::from_i128(e, b));
            p.div(&I256::from_i128(e, d))
                .to_i128()
                .unwrap_or_else(|| overflow(e))
        }
    }
}

/// ceil(a * b / d), a, b >= 0, d > 0.
pub fn mul_div_ceil(e: &Env, a: i128, b: i128, d: i128) -> i128 {
    check_inputs(e, a, b, d);
    match a.checked_mul(b) {
        Some(p) => {
            let q = p / d;
            if p % d == 0 {
                q
            } else {
                q.checked_add(1).unwrap_or_else(|| overflow(e))
            }
        }
        None => {
            let big_d = I256::from_i128(e, d);
            let p = I256::from_i128(e, a).mul(&I256::from_i128(e, b));
            let q = p.div(&big_d);
            let q = if q.mul(&big_d) == p {
                q
            } else {
                q.add(&I256::from_i128(e, 1))
            };
            q.to_i128().unwrap_or_else(|| overflow(e))
        }
    }
}

pub fn add(e: &Env, a: i128, b: i128) -> i128 {
    a.checked_add(b).unwrap_or_else(|| overflow(e))
}

pub fn mul(e: &Env, a: i128, b: i128) -> i128 {
    a.checked_mul(b).unwrap_or_else(|| overflow(e))
}

pub fn sub(e: &Env, a: i128, b: i128) -> i128 {
    a.checked_sub(b).unwrap_or_else(|| overflow(e))
}

/// floor(amount * bps / 10_000)
pub fn bps_floor(e: &Env, amount: i128, bps: u32) -> i128 {
    mul_div_floor(e, amount, bps as i128, BPS)
}

/// ceil(amount * bps / 10_000)
pub fn bps_ceil(e: &Env, amount: i128, bps: u32) -> i128 {
    mul_div_ceil(e, amount, bps as i128, BPS)
}

/// USDC value of `ustry` at `nav`, rounded down.
pub fn ustry_value(e: &Env, ustry: i128, nav: i128) -> i128 {
    mul_div_floor(e, ustry, nav, SCALE)
}

/// USTRY needed to be worth at least `usdc` at `nav`, rounded up.
pub fn ustry_for_value(e: &Env, usdc: i128, nav: i128) -> i128 {
    mul_div_ceil(e, usdc, SCALE, nav)
}

/// buy_ustry price: NAV + `spread_bps`, rounded up (USDC per USTRY, scale 1e7).
pub fn buy_price(e: &Env, nav: i128, spread_bps: u32) -> i128 {
    mul_div_ceil(e, nav, BPS + spread_bps as i128, BPS)
}

/// USTRY bought for `usdc` at NAV + `spread_bps`, rounded down. Computed in
/// one division, usdc * SCALE * 10_000 / (nav * (10_000 + spread)), so the
/// only rounding is the final floor.
pub fn ustry_for_usdc_at_spread(e: &Env, usdc: i128, nav: i128, spread_bps: u32) -> i128 {
    mul_div_floor(
        e,
        usdc,
        mul(e, SCALE, BPS),
        mul(e, nav, BPS + spread_bps as i128),
    )
}

/// OpenZeppelin ERC-4626 formula with a virtual offset, rounded down:
/// shares = assets * (supply + 10^offset) / (total_assets + 1)
pub fn shares_for_assets(e: &Env, assets: i128, supply: i128, total_assets: i128) -> i128 {
    mul_div_floor(
        e,
        assets,
        add(e, supply, CONFIG.virtual_shares),
        add(e, total_assets, 1),
    )
}

/// Inverse of `shares_for_assets`, rounded down:
/// assets = shares * (total_assets + 1) / (supply + 10^offset)
pub fn assets_for_shares(e: &Env, shares: i128, supply: i128, total_assets: i128) -> i128 {
    mul_div_floor(
        e,
        shares,
        add(e, total_assets, 1),
        add(e, supply, CONFIG.virtual_shares),
    )
}

/// Largest NAV increase allowed after `elapsed` seconds:
/// floor(nav * max_bps_per_day * elapsed / (10_000 * 86_400)).
pub fn max_nav_increase(e: &Env, nav: i128, elapsed: u64) -> i128 {
    let per_bps_second = mul_div_floor(
        e,
        nav,
        CONFIG.nav_max_increase_bps_per_day as i128 * elapsed as i128,
        1,
    );
    per_bps_second / (BPS * crate::config::DAY as i128)
}

/// true when `drop * 10_000 > base * bps`, i.e. the drop is strictly above `bps`.
pub fn exceeds_bps(e: &Env, drop: i128, base: i128, bps: u32) -> bool {
    mul_div_floor(e, drop, BPS, 1) > mul_div_floor(e, base, bps as i128, 1)
}

#[cfg(test)]
mod test {
    use super::*;

    #[test]
    fn rounding_directions() {
        let e = Env::default();
        assert_eq!(mul_div_floor(&e, 10, 10, 3), 33);
        assert_eq!(mul_div_ceil(&e, 10, 10, 3), 34);
        assert_eq!(mul_div_ceil(&e, 10, 9, 3), 30);
        assert_eq!(bps_ceil(&e, 1, 10), 1);
        assert_eq!(bps_floor(&e, 9_999, 1), 0);
    }

    #[test]
    fn i256_fallback() {
        let e = Env::default();
        let big = i128::MAX / 2;
        assert_eq!(mul_div_floor(&e, big, 4, 4), big);
        assert_eq!(mul_div_ceil(&e, big, 4, 4), big);
        assert_eq!(mul_div_ceil(&e, big, 3, 2), big / 2 * 3 + 2);
    }

    #[test]
    #[should_panic]
    fn negative_inputs_panic() {
        let e = Env::default();
        mul_div_floor(&e, -1, 1, 1);
    }

    #[test]
    fn share_formula_round_trip_never_gains() {
        let e = Env::default();
        // Empty vault: 1 USDC -> 1_000 * 1e7 shares (virtual offset 10^3).
        assert_eq!(shares_for_assets(&e, SCALE, 0, 0), SCALE * 1_000);
        for (assets, supply, total) in [
            (SCALE, 1_000, 0),
            (123_456_789, 5_000_000_000_000, 4_999_999_999),
            (7, 3, 11),
        ] {
            let s = shares_for_assets(&e, assets, supply, total);
            let back = assets_for_shares(&e, s, supply + s, total + assets);
            assert!(back <= assets);
        }
    }

    #[test]
    fn buy_price_and_amount_round_for_the_vault() {
        let e = Env::default();
        // 1.07 + 15 bps = 1.071605 exactly.
        assert_eq!(buy_price(&e, 10_700_000, 15), 10_716_050);
        // 1.0000001 + 15 bps = 1.00150011500... -> rounded up.
        assert_eq!(buy_price(&e, 10_000_001, 15), 10_015_002);
        // 1 USDC at 1.00 + 15 bps -> 0.998502246... USTRY, rounded down.
        assert_eq!(ustry_for_usdc_at_spread(&e, SCALE, SCALE, 15), 9_985_022);
        // The buyer never pays less than exactly NAV * 1.0015 per USTRY.
        for (usdc, nav) in [
            (SCALE, 10_700_000),
            (123_456_789, 10_000_001),
            (7, 14_999_999),
        ] {
            let out = ustry_for_usdc_at_spread(&e, usdc, nav, 15);
            assert!(out * nav * (BPS + 15) <= usdc * SCALE * BPS);
            assert!((out + 1) * nav * (BPS + 15) > usdc * SCALE * BPS);
            assert!(ustry_value(&e, out, nav) <= usdc);
        }
    }

    #[test]
    fn nav_increase_limit() {
        let e = Env::default();
        // 30 days at 5 bps/day on 1.07 = 150 bps = 160_500.
        assert_eq!(max_nav_increase(&e, 10_700_000, 30 * 86_400), 160_500);
        assert_eq!(max_nav_increase(&e, 10_700_000, 60), 3);
        assert!(exceeds_bps(&e, 51, 10_000, 50));
        assert!(!exceeds_bps(&e, 50, 10_000, 50));
    }
}
