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

No contract bug was found in this pass, and contract behavior did not change, so the
testnet contracts were not redeployed.

## Known limitations

- Single NAV source (the mocked issuer); bounded by the vault's NAV guards.
- The real USTRY issuer may be able to freeze or claw back USTRY; the mock cannot.
- Not audited; Scout not run (see above).
