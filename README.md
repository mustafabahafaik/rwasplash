# RWASplash: sponsor-funded savings campaigns for tokenized US Treasuries on Stellar

> Build Your Bridge hackathon (Rise In × Stellar Chile × Stellar Türkiye) · DeFi & Savings track · **testnet prototype, not audited**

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

# 3. Web app
npx create-next-app@latest web --ts --tailwind --eslint --app --src-dir --import-alias "@/*" --use-npm
cp -r web-src/. web/
cd web && npm i @stellar/stellar-sdk && npm run dev
```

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
