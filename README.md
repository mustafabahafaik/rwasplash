<div align="center">

# RWASplash

**Tokenized T-bill savings for USDC holders on Stellar.**

A NAV-priced savings vault for tokenized US T-bills, with instant exits, a fair withdrawal queue
and sponsor-funded rewards that bots can't farm. Sign in with a passkey: no wallet, no XLM, no seed phrase.

[![CI](https://github.com/mustafabahafaik/rwasplash/actions/workflows/ci.yml/badge.svg)](https://github.com/mustafabahafaik/rwasplash/actions/workflows/ci.yml)
![Network](https://img.shields.io/badge/network-Stellar%20testnet-7D00FF)
![Contracts](https://img.shields.io/badge/contracts-Soroban%20%28Rust%29-orange)
![Tests](https://img.shields.io/badge/contract%20tests-65%20passing-brightgreen)
![License](https://img.shields.io/badge/license-MIT-blue)

**[Live demo](https://rwasplash.vercel.app)** · **3-min video (coming soon)** <!-- VIDEO_LINK --> · **[How it works](#how-it-works)** · **[Contracts](#deployed-contracts)**

</div>

![RWASplash landing page](docs/assets/landing.png)

> [!WARNING]
> Hackathon prototype on Stellar **testnet**. Test assets only, no real funds, not audited.

## TL;DR

| | |
|---|---|
| **User** | USDC holders in Latin American Stellar wallets who want dollar T-bill returns without a brokerage, reached through wallets and anchors. |
| **Problem** | About $11.9M of tokenized US Treasuries (Etherfuse USTRY) is issued on Stellar, and over 90% of it sits outside DeFi, in plain accounts (Stellar mainnet Horizon, 2026-12-12). |
| **Solution** | A savings vault that prices shares only from the issuer NAV, pays small exits instantly, queues large ones fairly, and rewards savers for keeping balances over time. |
| **Onboarding** | Passkey smart accounts with fees sponsored through OpenZeppelin Channels: a saver never holds XLM. |
| **Proof** | Live testnet deployment, 65 contract tests including a randomized invariant test, a 12-step end-to-end testnet script, a 9-step passkey script, CI on every push. |
| **Track** | DeFi & Savings · Build Your Bridge (Rise In × Stellar Chile × Stellar Türkiye) |

## Try it in 60 seconds

![RWASplash savings app](docs/assets/app.png)

1. Open **[rwasplash.vercel.app/app](https://rwasplash.vercel.app/app)** and choose **Continue with passkey**, or connect any Stellar wallet set to Testnet (Varial, formerly Freighter · xBull · Albedo · LOBSTR · Hana · Rabet).
2. **Get test USDC**: 1,000 test USDC once a day. Passkey accounts need no trustline; a wallet account approves one USDC trustline first.
3. **Deposit 100 USDC**: you receive about 100 spUSD vault shares.
4. **+30 days** in the demo panel: NAV and campaign rewards accrue. **Claim to vesting** starts the 90-day vesting.
5. **Withdraw $20 instantly**: paid from the liquidity buffer with a 0.1% fee; the remaining daily limit is shown.
6. **Attack: post fake NAV $1.31**: a price of $1.31 (+22%) is posted to the oracle. The vault rejects it and keeps the old price.

> [!NOTE]
> The demo panel moves a shared demo clock forward, so dates in the app are shown relative to that clock.

## The problem

Tokenized Treasuries already live on Stellar, but most of them sit outside DeFi. USTRY earns in a plain account, but it
can't back loans safely, can't be paid out instantly in small amounts, and savers can't reach it directly without
per-asset onboarding.

![Idle capital meter on the /usage page](docs/assets/idle-capital.png)

- **Capital outside DeFi.** About $11.9M of USTRY is issued on Stellar. Over 90% of it sits in plain accounts; at most 9.5%
  (~$1.1M) is held by any Soroban contract or AMM pool, and that figure also counts contract wallets (Stellar mainnet
  Horizon, read 2026-12-12). The [/usage page](https://rwasplash.vercel.app/usage) reads these figures live from Horizon.
- **Unsafe pricing.** On 22 February 2026 a YieldBlox DAO lending pool on Blend V2 lost more than $10M after a single
  trade in the shallow USTRY/USDC market on the Stellar DEX pushed the oracle price from about $1.05 to over $100
  ([BlockSec analysis](https://blocksec.com/blog/yieldblox-dao-incident-on-stellar-oracle-misconfiguration-enabled-a-10m-drain)).
  The Blend contracts worked as designed; the pool priced collateral from a market that one trade could move.
  RWASplash never reads a DEX price: shares are priced only from the issuer NAV, and every NAV update is bounded.
- **Hard onboarding.** A first-time saver needs a wallet, a seed phrase, XLM for fees and a trustline before saving a
  single dollar.
- **Incentives that attract bots.** Fixed sign-up bonuses pay farms of fake accounts more than real users.

## How it works

1. **Deposit.** Savers deposit USDC and receive spUSD shares priced from the issuer NAV. The vault keeps an 8% USDC
   buffer and invests the rest in USTRY.
2. **Earn.** As the T-bill NAV grows, each share is worth more. A 10% performance fee on NAV gains goes half to the
   treasury and half to the reward reserve.
3. **Exit.** Small withdrawals are paid instantly from the buffer (10 bps fee, daily caps). Larger ones join a FIFO
   queue that redeems USTRY and pays min(value at request, value at settlement).
4. **Get rewarded.** Sponsors such as issuers or partners fund time-limited campaigns, shown separately from the
   return on savings. Rewards accrue on
   balance × time; claimed rewards vest linearly over 90 days. Withdrawing principal forfeits the same share of
   unvested rewards.
5. **Create usage.** Outside accounts can buy USTRY from the vault at NAV + 15 bps (capped at 2% of assets a day).
   This refills the buffer and creates on-chain demand for the asset.

A deposit, step by step (`deposit` and `deposit_usdc` in [`contracts/vault/src/lib.rs`](contracts/vault/src/lib.rs)):

```mermaid
sequenceDiagram
    autonumber
    actor S as Saver
    participant V as Vault
    participant E as MockEtherfuse
    participant U as USDC SAC
    participant T as USTRY SAC
    S->>V: deposit(user, usdc_amount, min_shares)
    V->>E: nav(): sync first, accepted only if it passes the NAV guards
    V->>V: check auth, not paused, mode Normal, oracle shows the accepted NAV (else NavPending), under 36 h old, at least 1 USDC
    V->>U: transfer usdc_amount from saver to vault
    V->>E: nav(): rebalance only if the oracle shows the accepted NAV
    opt buffer above 8% target + 2% band
        V->>E: subscribe(vault, excess USDC)
        E->>U: move the excess USDC to MockEtherfuse
        E->>T: mint USTRY to the vault at NAV
    end
    V->>V: shares = value added x (supply + 10^3) / (total assets + 1)
    Note over V: first deposit only: 1,000 dead shares locked in the vault
    V-->>S: mint spUSD, emit Deposit, revert if shares < min_shares
```

## Safety by design

Share value comes only from the issuer NAV, and every NAV update must pass these guards
([`contracts/vault/src/config.rs`](contracts/vault/src/config.rs), `check_nav` in
[`lib.rs`](contracts/vault/src/lib.rs)):

| Guard | Rule | What happens |
|---|---|---|
| Staleness | accepted NAV older than 36 h | deposits, instant exits, buys and queue processing stop; withdrawal requests and claims keep working |
| Increase cap | at most +5 bps per elapsed day since the last accepted NAV | larger jumps are rejected (`NavRejected`) |
| Band | 0.90 – 1.50 | out-of-band values are rejected |
| Future timestamp | NAV dated after the vault clock | rejected |
| Soft drop | more than 50 bps down | accepted, and the vault switches to exit-only (no deposits or buys; exits work) until the admin calls `resume` |
| Hard drop | more than 500 bps down | rejected; only the guardian can accept a real drop (`guardian_accept_nav`, drops only, band still applies) |
| Sync first | every deposit, exit, buy, campaign and queue call syncs the NAV before pricing | while the oracle shows a NAV the vault has not accepted: deposits, instant exits, buys and new campaigns revert (`NavPending`); the queue stays open and prices at the lower of the two NAVs |
| Pause | guardian only | blocks deposits, instant exits, buys and new campaigns, **never** the queue or claims |

Pause never blocks the queue, but a hard drop can: until it is accepted, the queue pays only from the USDC buffer, and
it stops once the last accepted NAV is 36 h old. Large NAV drops need guardian acceptance; a permissionless fallback is
on the roadmap.

Other protections: internal accounting (donations cannot move the share price), virtual shares plus dead shares
against inflation attacks, rounding in the vault's favor, daily exit caps (2% of assets, a quarter of that per user),
overflow checks in release builds, immutable WASM (no upgrade entry point).

![Fake NAV rejected](docs/assets/attack.png)

## Rewards that bots can't farm

A fixed sign-up bonus pays per account, so a bot farm that opens many small accounts takes most of the budget.
RWASplash pays rewards on balance × time over user shares only: splitting one balance over many accounts earns
exactly the same and only adds cost. The contract test `splitting_a_balance_over_accounts_earns_the_same` checks
this.

| Assumptions: 1,000 bot accounts, $50 each, $8,000 budget, $0.25 cost per account | Fixed $5 bonus | Balance × time |
|---|---|---|
| Return on a bot account's cost | ~19× | same as one account with the same capital |
| Share of the pool taken by the bots | ~62% | their share of total capital × time |
| Gain from splitting a balance | +$5 per extra account | zero |

These figures are assumptions, not measurements: see [docs/ECONOMICS.md](docs/ECONOMICS.md#bot-economics-fixed-bonus-vs-balance--time)
and the interactive calculator on [/usage](https://rwasplash.vercel.app/usage).

## Why Stellar

- **The asset is already here.** Etherfuse issues USTRY on Stellar; the capital exists, most of it is just outside DeFi.
- **Stellar Asset Contracts** let Soroban contracts hold and move classic assets such as USDC and USTRY directly.
- **Passkey smart accounts and OpenZeppelin Channels** remove XLM, seed phrases and trustlines from onboarding.
- **Fast, low-cost settlement** makes instant small exits practical.
- **Anchors** provide local-currency on and off ramps in many markets, including Latin America.

## Architecture

```mermaid
flowchart TB
    subgraph Savers
        PK["Passkey smart account (C...)"]
        WL["Stellar wallet (G...)"]
    end
    SP["Sponsor"]
    OB["Outside buyer"]
    subgraph Web["Next.js on Vercel"]
        UI["Savings app"]
        RL["/api/relay"]
        KA["/api/keepalive (daily cron)"]
        DM["/api/demo, /api/test-usdc"]
    end
    CH["OpenZeppelin Channels (pays fees)"]
    subgraph Chain["Stellar testnet · Soroban"]
        V["RWASplash Vault (spUSD)"]
        E["MockEtherfuse (NAV, subscribe, redeem)"]
        U["USDC SAC"]
        T["USTRY SAC"]
    end
    PK -->|"signs auth with passkey"| UI
    UI -->|"func + auth"| RL --> CH -->|"submits"| V
    WL -->|"signs tx"| UI
    UI -->|"wallet tx via RPC"| V
    SP -->|"fund_epoch"| V
    OB -->|"buy_ustry"| V
    KA -->|"repost accepted NAV"| E
    KA -->|"sync_nav"| V
    DM -->|"demo clock, fake NAV"| E
    DM -->|"mint test USDC"| U
    V <--> E
    V <--> U
    V <--> T
    E <--> T
```

Details: [docs/PASSKEYS.md](docs/PASSKEYS.md) (passkeys and the relay), [docs/TESTING.md](docs/TESTING.md),
[docs/SECURITY_REVIEW.md](docs/SECURITY_REVIEW.md), [docs/ECONOMICS.md](docs/ECONOMICS.md).

<details>
<summary><b>Vault interface</b></summary>

| Function | Who can call | What it does |
|---|---|---|
| `__constructor(admin, guardian, treasury, usdc, ustry, oracle)` | deployer, once | sets roles and tokens; there is no upgrade function |
| `deposit(user, usdc_amount, min_shares)` | the user | USDC in, spUSD out; Normal mode, not paused, fresh NAV, at least 1 USDC |
| `withdraw_instant(user, shares, min_out)` | the user | USDC from the buffer now, 10 bps fee, daily caps; works in exit-only |
| `request_withdraw(user, shares)` | the user | joins the FIFO queue (max 3 open, min 1 USDC); works while paused or stale |
| `process_queue(max_items)` | anyone | redeems USTRY and settles requests in order; needs a fresh NAV |
| `claim(id)` | the request owner | pays a settled request once |
| `fund_epoch(sponsor, usdc_amount, duration_secs)` | a sponsor | deposits the budget as reserve shares and starts a campaign |
| `close_epoch()` | anyone, after the end | returns the sponsor's unspent budget |
| `claim_rewards(user)` | the user | moves accrued rewards into 90-day vesting |
| `release(user)` | the user | pays the vested part |
| `buy_ustry(buyer, usdc_amount, min_ustry_out)` | anyone | buys USTRY from the vault at NAV + 15 bps, daily cap |
| `sync_nav()` | anyone | reads the oracle NAV and applies the guards |
| `rebalance()` | anyone | moves the buffer back toward 8% |
| `guardian_accept_nav()` | guardian | accepts a large NAV drop (drops only); vault goes exit-only |
| `pause()` / `unpause()` | guardian | stops deposits, instant exits, buys and new campaigns |
| `resume()` | admin | Normal mode again after exit-only |
| `mode`, `paused`, `now`, `config`, `nav_info`, `buffer_info`, `user_remaining_today`, `total_assets`, `accounting`, `value_of`, `preview_deposit`, `preview_withdraw_instant`, `preview_buy`, `queue_info`, `user_requests`, `withdraw_request`, `reward_info`, `user_rewards`, `buy_info`, `usage_stats`, `buyer_purchases` | anyone (read-only) | views for the app and the usage page |
| SEP-41 token: `balance`, `transfer`, `transfer_from`, `approve`, `allowance`, `burn`, `burn_from`, `total_supply`, `name`, `symbol`, `decimals` | holders | spUSD ("RWASplash Savings Share", 10 decimals); transfers checkpoint rewards |

</details>

## Deployed contracts

<!-- CONTRACTS:START -->
Stellar testnet, deployed 2026-12-15 (ids from [`deployments/testnet.json`](deployments/testnet.json)).

| Contract | ID | Explorer |
|---|---|---|
| RWASplash Vault | `CCLPJ5…TXQD2P` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CCLPJ5MXLJYRRK3VZIAEJ5TUCZOXANFFTLCZD2XBPLQRSFHELQTXQD2P) |
| spUSD share token (the vault itself) | `CCLPJ5…TXQD2P` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CCLPJ5MXLJYRRK3VZIAEJ5TUCZOXANFFTLCZD2XBPLQRSFHELQTXQD2P) |
| MockEtherfuse | `CCABND…BNSWEB` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CCABNDCU2XKD73VBBOJYAR54LSOIH4ULUCH24PJ6DEPJHK7HVPBNSWEB) |
| USDC (SAC, test asset) | `CBLAZK…GHJJQM` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CBLAZKLIJERDSIQFDEAML2CC435HN4ZV5MISKV43WXEZ2OUFNOGHJJQM) |
| USTRY (SAC, test asset) | `CCKMLW…K6YPTY` | [stellar.expert](https://stellar.expert/explorer/testnet/contract/CCKMLW32SYE3L4IKLV3F2BA2WFSMUS33UWIVFF2AVUOHSRH2KOK6YPTY) |
<!-- CONTRACTS:END -->

## Economics

| Item | Value |
|---|---|
| Yield split | 90% savers · 5% reward reserve · 5% protocol |
| USDC buffer | 8% of assets |
| USTRY yield | 3.5% a year (**assumption**; the [Etherfuse stablebonds page](https://www.etherfuse.com/stablebonds) showed ~3.5% on 2026-12-15) |
| Saver's estimated return, not guaranteed | ~2.9% a year from NAV: about 83% of what holding USTRY directly returns |
| Campaign rewards | shown separately; sponsor-funded and time-limited, not part of the ~2.9% |
| Protocol revenue, on-chain only | ~16 bps of TVL a year (the exit fee and the buy spread stay with savers) |
| Protocol revenue, with partnerships | ~46–52 bps of TVL a year (planning estimate, unsigned) |
| Break-even TVL | ~$28–34M on-chain only; ~$9–12M with partnerships (at an assumed ~$45–55k a year operating cost) |

On-chain fees alone need more TVL than all USTRY on Stellar today; the business depends on distribution partnerships.

All figures are assumptions; see [docs/ECONOMICS.md](docs/ECONOMICS.md) for the inputs and the calculation.

Proposed sponsor pilot (not signed): $5,000 streamed over 90 days to all savers in proportion to balance × time
(≈0.5¢ per $1 at $1M average TVL). Rewards vest over 90 days; withdrawing forfeits the unvested part, in proportion to
the amount withdrawn. Unspent budget goes back to the sponsor.

## Alternatives

- **[DeFindex](https://www.defindex.io)** (PaltaLabs, Chile): yield aggregator vaults that wallets and fintechs integrate
  through one API; its strategy list already includes a USDC-in/USDC-out "RWA Yields" source that covers USTRY.
- **[Blend](https://docs.blend.capital)**: lending pools on Stellar, where the return comes from borrowers and the risk
  includes how each pool prices collateral (see the YieldBlox pool above).
- **[Etherfuse direct](https://www.etherfuse.com/stablebonds)**: the best choice if you can do KYC and run a wallet,
  because you keep the full USTRY yield instead of about 83% of it.
- **[Franklin BENJI](https://stellar.org/case-studies/franklin-templeton)**: shares of Franklin Templeton's US-registered
  government money fund on Stellar, bought through Franklin's own app or institutional portal.

**What is different here:** a USDC-in/USDC-out savings contract priced only from NAV, with no lending leg, passkey
onboarding and instant small exits; it could plug into DeFindex as a strategy.

## Testing

- **65 contract tests**: 63 run in the default build (`mock_etherfuse` 5, vault 58) and 64 with `--features demo`
  (6 + 58); the demo build swaps two clock tests. Counts from the `cargo test` runs of 2026-12-15.
- **Randomized invariant test**: `randomized_actions_keep_invariants`, 20 seeds × 60 random steps, checks the
  invariants below after every step.
- **End-to-end on testnet**: `scripts\e2e-testnet.ps1`, 12 steps against the deployed contracts.
- **Passkey end-to-end**: `web/scripts/passkey-e2e.mjs`, 9 fee-sponsored steps (create account, test USDC, deposit,
  instant withdraw, queue request/process/claim, claim rewards, release).
- **CI**: [GitHub Actions](.github/workflows/ci.yml) runs both contract test builds, the web lint and the type check on
  every push.

Invariants checked:

1. Value of all shares ≤ total assets; accounted USDC/USTRY ≤ real balances.
2. Buffer ≥ reserved claims ≥ 0.
3. Share price never drops on user actions when NAV is unchanged.
4. Deposit then full redeem returns ≤ deposit.
5. Daily exits ≤ cap, per user ≤ cap / 4.
6. Queue is FIFO; each request is claimed once.
7. Rewards paid + accrued ≤ funded; vested ≤ allocated.
8. Guardian pause never blocks queue functions.
9. A NAV jump of +22% (1.07 → 1.31) is rejected; 30 days at 3.5% APR is accepted.

```powershell
cd contracts
cargo test
cargo test --features demo
cargo test -p vault randomized -- --nocapture
```

Details and the test for each invariant: [docs/TESTING.md](docs/TESTING.md). Review notes:
[docs/SECURITY_REVIEW.md](docs/SECURITY_REVIEW.md).

<details>
<summary><b>End-to-end testnet script (12 steps)</b></summary>

`scripts\e2e-testnet.ps1` runs the user journey against the deployed contracts (ids in `web\.env.local`) with
stellar-cli and prints PASS / FAIL per step. It needs the identities the deploy scripts create (`deployer`,
`usdc-issuer`, `nav-updater`, `guardian`, `sponsor`, `outside-buyer`) and makes a fresh `e2e-user` on every run.
Each run moves the shared demo clock 60 days ahead.

| Step | What it checks |
|---|---|
| a | `refresh-nav.ps1`: the vault's NAV is fresh, mode Normal, not paused |
| b | new `e2e-user`: friendbot, USDC trustline, 500 USDC minted |
| c | sponsor funds a 1,000 USDC, 30-day reward campaign (an ended one is closed first) |
| d | deposit 200 USDC: ~200 spUSD worth ~$200 |
| e | `demo_advance` 30 days + `sync_nav`: NAV and the user's value go up |
| f | `claim_rewards`: rewards move into the 90-day vesting schedule |
| g | another 30 days, `release`: the user's spUSD balance grows |
| h | `withdraw_instant` of $10 pays 9.99 USDC (10 bps fee) |
| i | `request_withdraw` $30, `process_queue`, `claim`: ~30 USDC paid |
| j | `outside-buyer` spends 20 USDC on `buy_ustry`: `usage_stats` counters grow |
| k | NAV 1.31 posted by the nav-updater is rejected (vault NAV unchanged), then the old NAV is restored and accepted |
| l | guardian `pause`: deposits fail with `Paused`, `request_withdraw` still works; then `unpause` |

</details>

## Run it yourself

Prerequisites: Rust stable with the `wasm32v1-none` target, stellar-cli 28, Node.js 22.18 or newer (CI and development use 24). The deploy
scripts are Windows PowerShell 5.1 scripts.

```powershell
# 1. Contract tests
cd contracts
cargo test
cargo test --features demo
cd ..

# 2. Full clean testnet deploy: mock USDC/USTRY, MockEtherfuse, vault, campaign, smoke test.
#    Creates the stellar-cli identities it needs and writes web\.env.local (secrets stay local).
powershell -ExecutionPolicy Bypass -File scripts\fresh-deploy.ps1

# 3. Web app (add CHANNELS_API_KEY to web\.env.local for passkeys, see docs/PASSKEYS.md)
cd web
npm ci
npm run dev
```

On macOS or Linux, `scripts/deploy-testnet.sh` deploys the mock USDC, mock USTRY and MockEtherfuse contracts; the
vault deploy (`scripts\deploy-vault.ps1`) is PowerShell only. `web/.env.example` lists every variable the app reads.

## Testnet demo vs mainnet

| Component | In this demo | On mainnet |
|---|---|---|
| USTRY | test asset minted by MockEtherfuse, no KYC | Etherfuse USTRY; in the pilot the operator is the KYB'd customer and the distribution partner KYCs each saver |
| buy_ustry | open in demo | allowlisted, KYC'd Etherfuse customers only, or disabled |
| NAV | posted by a nav-updater key, bounded by the vault | Etherfuse NAV plus an independent second source |
| USDC | test asset | Circle USDC |
| Time | demo clock (`demo_advance`, demo builds only) | ledger time |
| Admin | single key | native Stellar 2-of-3 multisig |
| Fee sponsorship | OpenZeppelin Channels testnet | Channels mainnet or a self-hosted relayer |

## Security considerations

- Testnet prototype, not audited.
- Share value comes only from the NAV, never from a DEX price.
- NAV updates are bounded: absolute band, per-day increase cap, drops switch the vault to exit-only, large drops need
  the guardian, and a NAV older than 36 h stops deposits, instant exits, buys and queue processing.
- An external review found that user actions could use a NAV the vault had not yet synced; fixed by syncing at the start of every user action, with regression tests.
- The guardian can pause deposits, instant exits, buys and new campaigns, never withdrawal requests, queue
  processing or claims. Large NAV drops need guardian acceptance; a permissionless fallback is on the roadmap.
- Internal accounting (token balances are never read for pricing), virtual shares plus dead shares, rounding in the
  vault's favor, overflow checks in release builds, immutable WASM.
- Passkeys use Smart Account Kit and the OpenZeppelin smart account contracts. `/api/relay` only forwards calls to
  our vault (with smart-account auth rooted in that call) and smart-account creation; everything else gets 403,
  and each account is rate limited. See [docs/PASSKEYS.md](docs/PASSKEYS.md).
- Known limitations: single NAV source, mocked issuer, the real USTRY issuer may be able to freeze or claw back,
  Smart Account Kit and the account contracts are unaudited, CoinFabrik Scout has not been run yet (see
  [docs/SECURITY_REVIEW.md](docs/SECURITY_REVIEW.md)).

## Compliance and assumptions

- Hackathon prototype on testnet; not a financial product, no investment or legal advice.
- **Custody.** In the pooled pilot the vault contract is the only USTRY holder: the operator is Etherfuse's customer (KYB)
  and the distribution partner KYCs each saver. A freeze of the vault's USTRY would affect every saver, which is why the
  pilot caps TVL; per-user accounts are on the roadmap.
- Any return is an estimate, not guaranteed. Rewards are a fixed, time-limited sponsor budget, shown separately from it.
- US persons and sanctioned jurisdictions are excluded. Türkiye retail only through a licensed crypto-asset service
  provider; Latin America through local anchors.
- Still to verify: Etherfuse partner terms, contract-account (smart wallet) support, local licensing.

## Keeping the demo alive

Judges may open the demo days after the last deploy. This keeps it working on its own:

- **NAV keepalive** (`/api/keepalive`, GET or POST, no auth): reads the vault first and does nothing while the
  accepted NAV is under 12 h old. Older than that, the nav-updater re-posts the accepted NAV (same value, new date)
  and the vault runs `sync_nav`, so it never reaches the 36 h staleness that closes deposits and instant exits.
  Rate limited; a parallel call that loses the race still counts as a success.
- **Lazy trigger**: `/` and `/app` call the keepalive once per browser session when they see a NAV 12 h or older,
  showing "Refreshing NAV…", then reload.
- **Daily cron**: `web/vercel.json` calls `/api/keepalive` every day at 06:00 UTC (the Hobby plan allows one run a day).
- **TTL**: `scripts\extend-ttl.ps1` extends the vault, MockEtherfuse, USDC and USTRY instances and the vault and
  mock WASM code by 60 days (capped at the network's `max_entry_ttl`, ~180 days on testnet). `fresh-deploy.ps1`
  runs it at the end. The contracts extend entries they touch to 30 days themselves.
- **Health**: `GET /api/health` (read-only, public addresses only) shows NAV and its age, mode, paused, buffer,
  instant-exit capacity left today, the campaign, the demo-clock offset, the XLM of the service accounts and the
  contract TTLs. `"ok": false` (HTTP 503) when the NAV is over 30 h old, the vault is paused or exit-only, a service
  account has under 100 XLM, or a TTL has under 7 days left.

## Roadmap

| Phase | Scope |
|---|---|
| Now | Testnet prototype: vault, queue, rewards, passkeys, sponsored fees (done) |
| Next | External audit and Scout run, Etherfuse partner API on testnet, second NAV source, permissionless fallback for large NAV drops |
| Pilot | Mainnet with capped TVL, 90-day sponsor pilot, multisig admin |
| Later | Non-custodial per-user accounts (each saver their own Etherfuse customer), multiple RWA issuers, DeFindex strategy, spUSD as Blend collateral |

## Built with

- **Contracts:** Rust, soroban-sdk 28, OpenZeppelin Stellar Contracts (`stellar-tokens` 0.8.0: fungible token,
  total supply, burnable, for spUSD), Stellar Asset Contracts, stellar-cli 28.
- **Web:** Next.js 16, React 19, Tailwind CSS 4, @stellar/stellar-sdk 17, Stellar Wallets Kit 2.8, Smart Account Kit
  0.11 (OpenZeppelin smart accounts with passkeys), OpenZeppelin Relayer Channels (fee sponsorship), three.js 0.187
  (landing scene, rendered in a Web Worker on an OffscreenCanvas), Vercel.

## Team

- **Mustafa Baha Faik** ([@mustafabahafaik](https://github.com/mustafabahafaik)) · Computer Engineering, Çanakkale Onsekiz Mart University
<!-- TEAM -->

## License

MIT. See [LICENSE](LICENSE).

<sub>Testnet demo; no real funds. Any return is an estimate, not guaranteed. Rewards are a limited sponsor campaign, shown separately from the return. Not available to US persons.</sub>
