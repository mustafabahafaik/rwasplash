# Security review notes (contracts)

Testnet prototype, **not audited**. This file records the automated and manual checks run on
`contracts/vault` and `contracts/mock_etherfuse`, and what came out of them. Design-level
security notes are in the README ("Security considerations").

## CoinFabrik Scout

**Not run on Windows.** `cargo install cargo-scout-audit` (v0.3.19) failed twice on
2026-12-12 (Windows 11, stable-msvc Rust 1.98):

1. First try: its build script installs `nightly-2025-09-18` and failed on a file lock while
   rustup created links (os error 32 / 183).
2. Second try, nothing else running: the build script could not build `dylint-link` for the
   `nightly-2025-09-18-x86_64-pc-windows-gnu` toolchain because the MinGW linker
   `x86_64-w64-mingw32-gcc` is not installed.

Per the time box, Scout was not pursued further. To run it later, use Linux, macOS or WSL:

```bash
cargo install cargo-scout-audit
cd contracts/vault && cargo scout-audit
cd ../mock_etherfuse && cargo scout-audit
```

## Clippy

`cargo clippy --all-targets -- -D warnings` and the same with `--features demo`: clean.
Five warnings were fixed, none silenced with `allow`:

| Where | Lint | Fix |
|---|---|---|
| `vault/src/lib.rs`, `fund_epoch` | `manual_range_contains` | `!(min..=max).contains(&duration_secs)`; same behavior |
| `vault/src/test.rs` (4x) | `cloned_ref_to_slice_refs` | `core::slice::from_ref(&u)` instead of `&[u.clone()]` |

## `unwrap` / `expect` / `panic!` in contract code (tests excluded)

No `expect(` and no bare `panic!(`: every contract error goes through `panic_with_error!`
with a code from `errors.rs`. Arithmetic in `math.rs` uses checked operations that end in
`VaultError::MathOverflow`. Four `unwrap()` calls remain; none can be triggered by a caller,
so they were left as they are, each with a comment:

| Where | Why it cannot fail |
|---|---|
| `vault/src/storage.rs` `get()` | Only reads Roles, Tokens, AcceptedNav, VaultMode and Book, which the constructor writes; instance storage lives as long as the contract |
| `vault/src/rewards.rs` `close()` | Re-reads the epoch that was read (and checked) a few lines above; `sync()` never removes it |
| `mock_etherfuse/src/lib.rs` `get_addr()` | Admin, NavUpdater, Usdc and Ustry are written by the constructor |
| `mock_etherfuse/src/lib.rs` `read_nav()` | The constructor writes the first NAV |

`unwrap_or(0)` / `unwrap_or(false)` defaults (paused flag, clock offset, counters) are not
failure paths.

## Randomized invariant test

`randomized_actions_keep_invariants`: 20 seeds x 60 random actions, all CLAUDE.md
invariants checked after every step. No violation found. See `docs/TESTING.md`.

## Findings

The automated pass of 2026-12-12 found no contract bug. An external review later found the
one below.

## Findings fixed

### User actions priced at a NAV the vault had not synced (fixed 2026-12-15)

**Problem.** `deposit`, `withdraw_instant`, `request_withdraw`, `process_queue` and `buy_ustry`
used the last accepted NAV and did not call `sync_nav`. When the oracle already published a new
NAV, the first caller could act at the old price, at the expense of the other holders:

| Scenario | Before the fix | After |
|---|---|---|
| (a) -4 % published, not synced: 5,000 USDC position leaves through the queue | paid 4,999.99 USDC | pays its part of the loss (at most ~4,816 USDC) |
| (b) -10 % published, refused by the guards: same exit | paid 4,999.99 USDC | priced at the oracle NAV (at most ~4,540 USDC) |
| (c) +4 bps published, not synced: deposit 50,000 USDC next to 50,000, sync, queue exit | +8.28 USDC, free of risk and fees | no profit |

**Fix** (`contracts/vault/src/lib.rs`).

- `sync_nav_internal` runs at the start of `deposit`, `fund_epoch`, `buy_ustry`,
  `withdraw_instant`, `request_withdraw` and `process_queue`.
- If the oracle NAV still differs from the accepted one (refused, or waiting for the guardian),
  `deposit`, `buy_ustry`, `withdraw_instant` and `fund_epoch` revert with `NavPending` (#30).
- The queue stays open: `request_withdraw` and `process_queue` price at
  min(accepted NAV, oracle NAV).
- `OracleAbovePrice` (#29) is no longer returned; `NavPending` covers it.

**Tests** (`contracts/vault/src/test.rs`). All five failed on the old code and pass now:
`unsynced_soft_drop_cannot_be_front_run_through_the_queue`,
`rejected_hard_drop_cannot_be_front_run_through_the_queue`,
`request_before_a_rejected_drop_settles_at_the_lower_nav`,
`unsynced_rise_cannot_be_captured_by_deposit_and_queue_exit`,
`refused_nav_blocks_trading_actions_but_never_the_queue`.
`randomized_actions_keep_invariants` got an "unsynced NAV" step and also fails on the old code.

Five older tests relied on acting at an unsynced NAV and were adapted, keeping what they check:
`attack_nav_1_31_is_rejected`, `buy_rejects_small_amounts_slippage_and_refused_oracle_price`,
`buy_fails_when_the_vault_has_too_little_ustry`, `queue_is_fifo_and_never_skips` and
`buy_is_blocked_when_paused_exit_only_or_nav_stale` (demo build only).

**Accepted trade-off.** The queue follows the oracle down even when the guards refuse the value.
If the oracle key published a false, very low NAV, anyone could call `process_queue` and settle
the waiting requests at that price for good; the difference would stay with the remaining
holders. Pausing settlement while a NAV is pending would avoid this, but would let a refused NAV
hold up the queue.

## Known limitations

- Single NAV source (the mocked issuer); bounded by the vault's NAV guards.
- The real USTRY issuer may be able to freeze or claw back USTRY; the mock cannot.
- Not audited; Scout not run (see above).
