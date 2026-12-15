# RWASplash

Sponsor-funded savings campaigns for tokenized US Treasuries on Stellar.

**Live demo:** https://rwasplash.vercel.app (Stellar Testnet, Vercel auto-deploys on push to main)

# CLAUDE.md: project brief for Claude Code

Hackathon: **Build Your Bridge** (Rise In x Stellar Chile x Stellar Turkiye), DeFi & Savings track.
Build Dec 8-20 2026, **submit by Dec 20 noon** (public GitHub repo linked on every member's Stellar Passport).
Judges: Stellar Chile, Rise In, SDF, Trustless Work. They want: a working demo, a clear README, a real problem.

## One-line pitch
Tokenized T-bill savings for USDC holders on Stellar.
~$11.9M of tokenized US Treasuries (Etherfuse USTRY) is issued on Stellar and over 90% of it sits outside DeFi, in plain
accounts: only ~$1.1M (9.5%) is held by any Soroban contract or AMM pool, and Horizon cannot tell how much of that is
real DeFi rather than contract wallets (mainnet Horizon, 2026-12-12; earlier DefiLlama snapshot showed ~$0 in DeFi).
We build a savings vault + distribution layer: users deposit USDC (no XLM, no seed phrase planned via passkey),
earn T-bill yield, withdraw small amounts instantly, and earn sponsor-funded vesting rewards for holding over time
(a sponsor-funded campaign where rewards follow balance x time, not trading volume, so wash trading earns nothing).

## Environment (IMPORTANT)
- Windows, **Windows PowerShell 5.1**. Not macOS.
- stellar-cli **28.0.0**, soroban-sdk **28**, Rust target `wasm32v1-none` installed.
- In PowerShell, pass the contract-args separator quoted: `stellar contract invoke ... '--' fn --arg x`.
- Keep `.ps1` files **ASCII only** (PS 5.1 reads BOM-less files as ANSI).
- Run scripts with `powershell -ExecutionPolicy Bypass -File scripts\<name>.ps1`.
- Contract tests: `cd contracts; cargo test; cargo test --features demo` (both must pass).
- Web: Next.js 16 app in `web/`. `cd web; npm run dev`.
- Never commit secrets: `web/.env.local` and `.stellar/` are gitignored. Testnet only.

## Repository
```
contracts/
  mock_etherfuse/   DONE + tested. Testnet stand-in for Etherfuse.
  vault/            TO BUILD (spec below)
scripts/
  deploy-testnet.ps1  Windows deploy (mock USDC, mock USTRY, MockEtherfuse) -> writes web/.env.local
  deploy-testnet.sh   bash equivalent
web/                Next.js app
```

## MockEtherfuse (done)
- `nav() -> NavData { nav: i128 (scale 1e7), as_of: u64 }`, `now() -> u64` (ledger time + demo offset).
- `set_nav(nav, as_of)` by nav_updater. **Deliberately unbounded** (the vault must reject absurd jumps).
- `subscribe(user, usdc) -> ustry` and `redeem(user, ustry) -> usdc` at NAV, no KYC (real Etherfuse requires KYC).
- `preview_subscribe`, `preview_redeem`, `usdc()`, `ustry()`.
- Demo feature only: `demo_advance(days, apr_bps)`: moves the shared clock and accrues NAV in one call.
- USTRY is a Stellar Asset Contract whose admin is MockEtherfuse. Errors: `Error` enum, contract panics with it,
  so `try_*` in tests returns `soroban_sdk::Error` (convert with `.into()`).

## Vault spec (contracts/vault)
Single Soroban contract. Immutable (no upgrade entry point). All math in one `math.rs` (checked, I256 or checked i128),
rounding always in the vault's favor. Internal accounting only: **never derive value from `token.balance()`**
(donations must not change share price).

### Constants (start values, keep in one config struct)
| name | value |
|---|---|
| SCALE (NAV and token decimals) | 1e7 |
| buffer target (USDC kept liquid) | 800 bps of total assets |
| instant exit fee | 10 bps |
| instant exit daily cap | 200 bps of total assets |
| per-user daily cap | daily cap / 4 |
| NAV max staleness | 36 h |
| NAV max increase | 5 bps per day of elapsed clock time |
| NAV absolute band | 0.90 - 1.50 |
| NAV soft drop -> ExitOnly | > 50 bps |
| NAV hard drop -> reject (guardian can accept) | > 500 bps |
| performance fee | 10% of NAV gain: 5% treasury, 5% reward reserve |
| buy_ustry spread | NAV + 15 bps, daily cap 200 bps of total assets |
| reward vesting | 90 days linear |
| min deposit | 1 USDC |
| virtual share offset / dead shares | 10^3 virtual + 1000 dead shares on first deposit |

### Clock
`now()` = in `--features demo` builds: `mock_etherfuse.now()`; otherwise `env.ledger().timestamp()`.
One clock for NAV staleness, rate limits, rewards and vesting.

### Functions
**Must**
- `__constructor(admin, guardian, treasury, usdc, ustry, oracle /*mock_etherfuse*/)`
- SEP-41 share token ("RWASplash Savings Share", symbol "spUSD", 10 decimals = 7 asset + 3 virtual offset, like OZ). Prefer OpenZeppelin stellar-contracts
  (fungible, access control, pausable). Spend max 30-60 min checking whether the OZ vault extension lets us
  override `total_assets`; if not, use OZ fungible + our own copy of the OZ formula
  `shares = assets * (supply + 10^offset) / (total_assets + 1)`.
- `total_assets() = usdc_accounted + ustry_accounted * nav / SCALE - reserved_claims`
- `sync_nav()` (permissionless): reads oracle `nav()`, applies the guards above. Rejected -> keep last accepted NAV,
  emit `NavRejected { proposed, current, reason }`. Accepted increase -> accrue performance fee (Should, see below).
- `deposit(user, usdc_amount, min_shares) -> shares`: Normal mode + fresh NAV required; mint shares; then `rebalance`.
- `rebalance()`: keep USDC near buffer target; subscribe the excess into USTRY via the oracle.
  NOTE: when the vault calls `oracle.subscribe(vault, x)` / `oracle.redeem(vault, x)`, the nested token
  `transfer`/`burn` from the vault needs `env.authorize_as_current_contract(...)` for those sub-invocations.
- `withdraw_instant(user, shares, min_out) -> usdc`: from the buffer, fee 10 bps, daily cap + per-user cap,
  revert `UseQueue` when the buffer cannot pay. Blocked in ExitOnly? NO: ExitOnly blocks deposits/buy only.
- `mode()`: Normal | ExitOnly. `nav_info()`, `buffer_info()` (buffer, cap used today, remaining), `preview_*`.
- Events: Deposit, WithdrawInstant, NavSynced, NavRejected (use `#[contractevent]`).

**Should**
- Queue: `request_withdraw(user, shares) -> id`, `process_queue(max_items)` (permissionless; redeems USTRY via oracle
  and settles FIFO), `claim(id)`. Payout = min(value at request, value at settlement). Min amount, max 3 open
  requests per address, each item in its own persistent key. **Pause can never block request/process/claim.**
- Guardian `pause()/unpause()`: blocks deposit, withdraw_instant, buy_ustry only.
- Performance fee on accepted NAV increase, minted as shares to treasury and to the reward reserve (held by the vault).
- Rewards (sponsor-funded campaign): `fund_epoch(sponsor, usdc_amount, duration_secs)` deposits sponsor USDC as shares into
  the reward reserve and starts an epoch (rate = budget / duration). Synthetix rewardPerShare over **user** shares
  (exclude vault-held, treasury, dead shares); checkpoint on every balance change incl. share transfers.
  `claim_rewards(user)` moves accrued into a 90-day linear vesting schedule (one schedule per user: release vested
  part, then restart with unvested + new). `release(user)`. Withdrawing principal forfeits the unvested part back to
  the reserve. Unspent budget after the epoch can be returned to the sponsor.
- `buy_ustry(buyer, usdc_amount, min_out)`: outsiders buy USTRY from the vault at NAV + 15 bps, daily capped,
  disabled when NAV is stale or mode is ExitOnly. USDC goes to the buffer. (This is the on-chain "usage" metric.)
  There is NO reverse direction (nobody can sell USTRY to the vault).

**Could**
- Attested $5 bonus: `claim_bonus(user, amount, epoch, nonce, deadline, sig)` ed25519 attestor signature with domain
  separation (contract id + network id), per-epoch budget, once per user, 7-day expiry, nonce in persistent storage,
  paid from a pre-funded pool as vesting shares. Mock attestor key, labeled as mock.

**Won't (do not build)**: Curve, real SEP-24/SEP-45/KYC, CAP-84, ML-DSA, x402, Trustless Work, upgradeability,
mainnet deploy, in-kind USTRY deposits, selling USTRY to the vault.

### Roles
admin (deployer; document a native Stellar 2-of-3 multisig for mainnet), guardian (pause only), treasury (fee receiver).
Nobody can move user funds. Storage: config in instance; balances, vesting, queue items, nonces in persistent; extend
TTL on access.

### Tests (required)
Unit tests with both contracts registered (register MockEtherfuse in the vault tests, SACs via
`register_stellar_asset_contract_v2`). Invariants (proptest if time allows):
1. value of all shares <= total assets; accounted USDC/USTRY <= real balances
2. buffer >= reserved claims >= 0
3. share price never drops on user actions when NAV is unchanged
4. deposit then full redeem returns <= deposit
5. daily used <= cap, per-user <= cap/4
6. queue FIFO, each item claimed once
7. rewards paid + accrued <= funded; vested <= allocated
8. guardian pause never blocks queue functions
9. NAV jump +22% (1.07 -> 1.31) is rejected; demo_advance 30 days at 3.5% APR is accepted

## Web app (web/)
- `/` landing: DONE (logo, headline, buttons, three.js Saturn pushing against an elastic membrane, in a Web Worker; an opening logo intro once per session, `/intro?loop=1` loops it for recording). Light theme by default, dark as an option (sun/moon toggle, `rwas-theme` in localStorage, inline head script). Idle capital meter lives at the top of `/usage`.
- `/app`: connect wallet (Stellar Wallets Kit 2.8 picker, `authModal`: Varial first and default, then xBull, Albedo (web, no
  extension), LOBSTR, Hana, Rabet; wallet id stored with the address. Freighter was renamed Varial on 2026-10-29; UI says
  "Varial (formerly Freighter)". Only Varial reports its network; every wallet signs with the Testnet passphrase), balances in $, deposit, instant withdraw (show
  remaining cap today), queue withdraw, rewards + vesting bar.
- Demo controls (server-side Next.js route handlers, secrets only in `.env.local`):
  "+7 days" / "+30 days" -> `mock_etherfuse.demo_advance` then `vault.sync_nav`;
  "Attack" -> nav-updater posts NAV 1.31 then `vault.sync_nav` -> show NavRejected.
- `/usage`: USTRY in the vault, buy_ustry count/volume (RPC getEvents), live meter with snapshot fallback.
- Economics table + bot ROI table (static, numbers below).
- UI in English. Footer disclaimer: "Testnet demo; no real funds. Any return is an estimate, not guaranteed. Rewards are
  a limited sponsor campaign, shown separately from the return. Not available to US persons."
- Contract calls: generate TS bindings with `stellar contract bindings typescript`.
- Passkey wallet + OpenZeppelin Channels relayer (testnet endpoint) is a **timeboxed experiment (max 3 h)**.
  If it fails, keep the wallet picker. The relayer must sponsor exits too, not only deposits.

## Economics (for the README / slide; assumptions stated)
Split of yield: 90% users / 5% growth (rewards) / 5% protocol. Buffer 8%. Assumed USTRY yield 3.5% (source: Etherfuse
stablebonds page, https://www.etherfuse.com/stablebonds, "~3.5%" on 2026-12-15). Saver's estimated return, not
guaranteed: ~2.9% from NAV, about 83% of holding USTRY directly; campaign rewards are shown separately. Protocol
revenue: ~16 bps of TVL on-chain only, ~46-52 bps with partnerships (unsigned). Break-even TVL: ~$28-34M on-chain only,
~$9-12M with partnerships. On-chain fees alone need more TVL than all USTRY on Stellar today; the
business depends on distribution partnerships.
Sponsor offer to Etherfuse: $5,000 streamed over 90 days to all savers in proportion to balance x time (~0.5 cents per $1
at $1M average TVL). Rewards vest over 90 days; withdrawing forfeits the unvested part (pro rata to the withdrawal).
Bot ROI: a fixed $5 sign-up bonus pays a bot ~19x (1,000 bot accounts take ~62% of an $8k pool); balance x time rewards
give zero gain from splitting accounts.

## Demo (3 min video, English)
1. Idle capital meter (live, mainnet): "$11.9M issued, over 90% outside DeFi".
2. Deposit 100 USDC (passkey if it works, else Varial (formerly Freighter); Albedo needs no extension).
3. "+30 days": NAV and balance up, vesting bar moves.
4. Instant withdraw, remaining daily cap shown.
5. Attack: NAV 1.31 posted -> vault rejects (NavRejected), explorer link.
6. Outside account calls buy_ustry -> usage counter goes up.
7. Bot ROI + honest economics table + roadmap.

## Timeline
- Dec 11: mock contracts deployed to testnet, repo on GitHub (public).
- Dec 12: vault Must functions + tests, deployed.
- Dec 13-14: /app with Freighter (deposit / withdraw / demo buttons / attack).
- Dec 15: GATE: someone who did not write the code runs deposit -> +30 days -> withdraw -> attack rejected, clean browser.
- Dec 15-16: Should items (queue, rewards, buy_ustry), passkey experiment (timeboxed).
- **Dec 17: feature freeze.** Dec 18-19: video, README. **Dec 20 noon: submit.**

## README must include (final)
One-line summary, problem numbers with dates, video link, mermaid architecture diagram, Stellar tools used, testnet
contract addresses + explorer links, how to run, what is mocked, Security Considerations, Compliance & Assumptions,
roadmap (non-custodial target architecture, Etherfuse partner API with per-user KYC, multi-issuer, audit, Blend
collateral), team.

### Security Considerations (draft)
Testnet prototype, not audited. Share value comes only from NAV, never from a DEX price (on 22 Feb 2026 a YieldBlox DAO
lending pool on Blend V2 lost more than $10M after a single trade in the shallow USTRY/USDC market on the Stellar DEX
pushed the oracle price from about $1.05 to over $100; the Blend contracts worked as designed, the pool priced
collateral from a market one trade could move; source: BlockSec, https://blocksec.com/blog/yieldblox-dao-incident-on-stellar-oracle-misconfiguration-enabled-a-10m-drain). NAV updates are bounded (band, per-day increase cap, drops -> exit-only, 36 h staleness
blocks deposits/instant exits). Guardian can pause deposits and instant exits, never the queue or claims. Large NAV drops
need guardian acceptance; a permissionless fallback is on the roadmap. Internal
accounting, virtual shares + dead shares, rounding in the vault's favor. Immutable WASM. Known limitations: single NAV
source, mocked issuer, unaudited passkey kit, the real USTRY issuer may be able to freeze/claw back.

### Compliance & Assumptions (draft)
Hackathon prototype on testnet; not a financial product, no investment or legal advice. In the pooled pilot the vault
contract is the only USTRY holder: the operator is Etherfuse's customer (KYB) and the distribution partner KYCs each
saver. A freeze of the vault's USTRY would affect every saver, which is why the pilot caps TVL; per-user accounts are on
the roadmap. Rewards are a fixed, time-limited sponsor budget, shown separately from the estimated return (not
guaranteed). US persons and sanctioned jurisdictions excluded; Turkiye retail only
through a licensed crypto-asset service provider; LatAm via local anchors. To verify: Etherfuse partner terms,
contract-account wallet support, local licensing.
