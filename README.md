# RWASplash: sponsor-funded savings campaigns for tokenized US Treasuries on Stellar

**Live demo:** https://rwasplash.vercel.app (Stellar Testnet — any Stellar wallet set to Testnet: Varial (formerly Freighter), xBull, Albedo, LOBSTR…)

> Build Your Bridge hackathon (Rise In × Stellar Chile × Stellar Türkiye) · DeFi & Savings track · **testnet prototype, not audited**

Runs on Stellar **testnet** with mock USDC and mock USTRY: no real money, test funds only.

> New wallet-connected sites can be flagged by wallet security scanners; this is a testnet-only demo with test funds.
> Wallets (Stellar Wallets Kit picker): Varial (formerly Freighter, renamed on 2026-10-29), xBull, Albedo (web wallet, no
> extension needed), LOBSTR, Hana, Rabet; set the wallet to Testnet. The demo clock can run months ahead of
> real time, so the site shows NAV, queue, campaign and vesting times relative to the demo clock.

About $11.9M of tokenized US Treasuries (Etherfuse USTRY) is issued on Stellar, and over 90% of it sits idle in plain accounts. Only about $1.1M (9.5%) is held by any Soroban contract or AMM pool, and that figure also counts contract wallets, so the share actually at work in Stellar DeFi is at most that (Stellar mainnet Horizon, 2026-12-12). RWASplash is a savings vault plus a distribution layer: users deposit USDC with a passkey (no XLM, no seed phrase), earn T-bill yield, withdraw small amounts instantly, and earn sponsor-funded, vesting rewards for keeping savings over time.

## Status

| Day | Milestone | State |
|---|---|---|
| 1 (Dec 8) | Repo, MockEtherfuse contract + tests, mock USDC/USTRY on testnet, landing page with dead-capital meter and live NAV | ✅ in progress |
| 2 (Dec 9) | Gate: passkey wallet + OpenZeppelin Channels relayer, one sponsored call | ⏳ |
| 3-5 | Vault: deposit, NAV guards, instant exit, demo clock | ⏳ |
| 6-8 | Queue, rewards + vesting, `buy_ustry`; end-to-end flow tested on Dec 15 | ⏳ |

## Repository layout

```
contracts/            Soroban (Rust) workspace
  mock_etherfuse/     Testnet stand-in for Etherfuse: NAV, subscribe/redeem, shared demo clock
scripts/
  deploy-testnet.sh   Deploys mock USDC, mock USTRY and MockEtherfuse; writes web/.env.local
web/                  Next.js app (created with create-next-app, see Quickstart)
web-src/              Our app files, copied over the generated app
```

## Quickstart

```bash
# 1. Contracts
cd contracts && cargo test && cargo test --features demo && cd ..

# 2. Testnet deploy (needs stellar-cli)
./scripts/deploy-testnet.sh
powershell -ExecutionPolicy Bypass -File scripts\fresh-deploy.ps1  # full clean testnet deploy, demo clock at +0

# 3. Web app
npx create-next-app@latest web --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm
cp -r web-src/. web/
cd web && npm i @stellar/stellar-sdk && npm run dev
```

## End-to-end test on testnet

`scripts\e2e-testnet.ps1` runs the whole user journey against the deployed testnet contracts (the ids in
`web\.env.local`) with stellar-cli, and prints PASS / FAIL per step plus a summary. It needs the identities the
deploy scripts create (`deployer`, `usdc-issuer`, `nav-updater`, `guardian`, `sponsor`, `outside-buyer`) and makes a
fresh `e2e-user` on every run.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\deploy-testnet.ps1   # once
powershell -ExecutionPolicy Bypass -File scripts\deploy-vault.ps1     # once per vault
powershell -ExecutionPolicy Bypass -File scripts\e2e-testnet.ps1
```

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

Each run moves the shared demo clock forward 60 days. Exit code 0 means every step passed.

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

## What is mocked (testnet)

- **USDC and USTRY** are our own testnet assets.
- **MockEtherfuse** mints and redeems USTRY at NAV with no KYC. The real Etherfuse requires customer verification.
- MockEtherfuse accepts any positive NAV **on purpose**: bounding NAV jumps is the vault's job (see the demo's attack scene).
- The demo clock (`demo_advance`) exists only in `--features demo` builds.

## Built with

Soroban (Rust, soroban-sdk), Stellar Asset Contracts, stellar-cli, @stellar/stellar-sdk, Next.js. Planned: OpenZeppelin Stellar Contracts (vault, access control, pausable), passkey smart accounts, OpenZeppelin Channels relayer, CoinFabrik Scout.

## Security Considerations / Compliance & Assumptions

To be completed (drafts are ready; see project notes).

## Team

TODO
