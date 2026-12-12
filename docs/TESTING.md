# Testing

Soroban contract tests for RWASplash. The vault tests register both contracts in one
`soroban_sdk::Env`: the real `MockEtherfuse` contract and two Stellar Asset Contracts
(`register_stellar_asset_contract_v2`) for mock USDC and mock USTRY.

## Totals

| Build | mock_etherfuse | vault | Total |
|---|---|---|---|
| `cargo test` | 5 | 53 | **58** |
| `cargo test --features demo` | 6 | 53 | **59** |

The demo build swaps two tests: `demo_advance_moves_clock_and_accrues_nav` (mock) is
demo-only, and the vault runs `demo_advance_30_days_at_3_5_apr_is_accepted` in place of
`thirty_days_at_3_5_apr_is_accepted`. In demo builds the vault clock is
`MockEtherfuse.now()` (ledger time + demo offset); otherwise it is the ledger timestamp.

## How to run

From `contracts/` (the workspace root; `--features demo` only resolves there):

```powershell
cargo fmt --all -- --check
cargo clippy --all-targets -- -D warnings
cargo clippy --all-targets --features demo -- -D warnings
cargo test
cargo test --features demo
stellar contract build --features demo
```

One test: `cargo test -p vault randomized -- --nocapture` (prints the duration and how often
each action went through).

The full vault suite takes about 1-1.5 minutes in a debug build; most of it is the
randomized test. The end-to-end run against the deployed testnet contracts is separate:
see "End-to-end testnet script (12 steps)" under "Testing" in the README (`scripts\e2e-testnet.ps1`).

## Invariants (CLAUDE.md) and the tests that check them

Two helpers in `vault/src/test.rs` hold most of the checks and run after every action in
the tests that call them:

- `check_invariants()`: invariants 1, 2 and the daily-cap part of 5. Called in 34 tests.
- `check_rewards(holders)`: invariant 7, reserve backing, and that the reward supply equals
  what users hold. Called in 9 tests.
- `assert_price_not_lower(before, after)`: invariant 3.

| # | Invariant | Tests |
|---|---|---|
| 1 | Value of all shares <= total assets; accounted USDC/USTRY <= real balances | `check_invariants` in 34 tests, e.g. `donations_do_not_change_share_price`, `invariants_hold_through_mixed_queue_activity`; `randomized_actions_keep_invariants` |
| 2 | Buffer >= reserved claims >= 0 | `check_invariants`, e.g. `use_queue_when_buffer_is_empty_then_rebalance_refills`, `invariants_hold_through_mixed_queue_activity`, `payout_is_lower_value_when_nav_falls`; `randomized_actions_keep_invariants` |
| 3 | Share price never drops on user actions when NAV is unchanged | `first_deposit_locks_dead_shares_and_invests_excess`, `withdraw_instant_charges_fee_and_never_returns_more_than_deposit`, `request_escrows_shares_and_is_price_neutral`, `invariants_hold_through_mixed_queue_activity`, `buying_never_lowers_the_share_price`, `donations_do_not_change_share_price`; `randomized_actions_keep_invariants` |
| 4 | Deposit then full redeem returns <= deposit | `deposit_then_full_exit_never_profits`, `withdraw_instant_charges_fee_and_never_returns_more_than_deposit` |
| 5 | Daily used <= cap, per user <= cap / 4 | `daily_cap_and_per_user_cap`, `buy_daily_cap_is_separate_from_the_instant_exit_cap`; `randomized_actions_keep_invariants` |
| 6 | Queue is FIFO, each item claimed once | `queue_is_fifo_and_never_skips`, `each_request_is_claimed_once_by_its_owner`, `fourth_open_request_and_tiny_request_are_rejected`; `randomized_actions_keep_invariants` (claims once, second claim must fail) |
| 7 | Rewards paid + accrued <= funded; vested <= allocated | `rewards_accrue_over_30_days_and_fully_vest_after_90`, `reward_invariants_hold_through_mixed_activity`, `withdrawing_principal_forfeits_the_same_fraction_of_unvested_rewards`, `one_campaign_at_a_time_and_unspent_budget_returns_to_sponsor`, `splitting_a_balance_over_accounts_earns_the_same`, `vault_held_and_treasury_shares_earn_no_rewards`; `randomized_actions_keep_invariants` |
| 8 | Guardian pause never blocks queue functions | `queue_runs_while_paused_and_only_guardian_pauses`; `randomized_actions_keep_invariants` (request, process and claim never fail with `Paused`) |
| 9 | NAV jump +22 % (1.07 -> 1.31) is rejected; 30 days at 3.5 % APR is accepted | `attack_nav_1_31_is_rejected`, `demo_advance_30_days_at_3_5_apr_is_accepted` (demo) / `thirty_days_at_3_5_apr_is_accepted` (normal), plus `increase_is_limited_per_elapsed_day`, `out_of_band_nav_is_rejected`, `soft_drop_switches_to_exit_only`, `small_drop_stays_normal`, `hard_drop_is_rejected_until_guardian_accepts`, `stale_nav_blocks_deposit_and_instant_exit` |

## Randomized invariant test

`randomized_actions_keep_invariants` (in `vault/src/test.rs`) runs **20 seeds x 60 steps**
with a small xorshift64* PRNG, so it needs no extra dependency and every run is
reproducible.

Each seed starts a fresh vault with 4 savers (1,000-20,000 USDC deposited each), an outside
USTRY buyer and sponsors created on demand. Each step picks a weighted random action for a
random saver:

| Action | Notes |
|---|---|
| `deposit` | 1-5,000 USDC; 1 in 10 is below the 1 USDC minimum and must be refused |
| `withdraw_instant` | $1-150 of shares |
| `request_withdraw` | 5-40 % of the balance; the id is remembered |
| `process_queue` | 1-5 items |
| `claim` | a remembered request; after a successful claim a second claim must fail |
| `claim_rewards`, `release` | release prefers a saver with vested rewards |
| `buy_ustry` | outside buyer, 0.5-300 USDC |
| advance 1-7 days | oracle NAV accrues at 3.5 % APR, then `sync_nav`; after a drop the admin sometimes calls `resume` so a seed is not ExitOnly for the rest of its run |
| small NAV drop | 0.1-2 %: either side of the 0.5 % ExitOnly threshold, never a hard drop |
| `fund_epoch` | 100-2,000 USDC for 1-30 days; an ended campaign is closed first |
| guardian pause / unpause | to check that the queue still works while paused |

Expected refusals (daily caps, stale NAV, ExitOnly, Paused, nothing to claim, an active
campaign...) are called with `try_` and skipped. After **every** step the test runs
`check_invariants()`, `check_rewards()` over every account that ever held user shares, the
per-user daily cap, and, for every action that does not move the NAV, the
price-never-drops check.

A failure names the seed, the step and the action, e.g.
`randomized test failed: seed 7, step 10 (ClaimRewards): <assertion>`.

So that it cannot pass by refusing everything, the test also asserts that every kind of
action went through at least once across the 20 seeds. A typical run (debug build, about
35 s on its own) reports, in the order deposit, withdraw_instant, request, process, claim,
claim_rewards, release, buy, advance, drop, fund, pause:
`[56, 48, 109, 58, 47, 41, 9, 47, 122, 58, 15, 62]`.
