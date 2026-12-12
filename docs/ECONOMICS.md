# Economics

Every figure on this page is an estimate built on the assumptions listed with it. It is not a forecast and not
investment advice. The protocol parameters (buffer, fees, spread) are read from the vault contract
(`contracts/vault/src/config.rs`); the market inputs are assumptions.

## Inputs

| Input | Value | Source |
|---|---|---|
| USTRY net yield | 3.5% a year | **Assumption.** The December 2026 rate is not verified. For scale: the 2025 average 3-month T-bill rate was 4.21% (project notes). |
| USDC buffer | 8% of total assets, earns nothing | `buffer_target_bps = 800` |
| Performance fee | 10% of NAV gains above the high-water mark | `perf_fee_bps = 1000` |
| Fee split | half to the treasury, half to the vault's reward reserve | `perf_fee_treasury_bps = 5000` |
| Instant exit fee | 10 bps of the withdrawn value, **stays in the vault** | `exit_fee_bps = 10` |
| `buy_ustry` spread | NAV + 15 bps, **stays in the vault** | `buy_spread_bps = 15` |
| Reward vesting | 90 days, linear | `reward_vesting_secs` |

The performance fee is charged only on the USTRY part of the assets (`take_performance_fee` in
`contracts/vault/src/rewards.rs`), and it is paid by minting new shares, not by moving USDC.

## Split of the yield

Of every dollar of T-bill yield the vault earns: **90% to savers** (through the share price), **5% to the reward
reserve** (it funds savings campaigns, so it also goes back to savers who keep their balance), **5% to the
protocol treasury**.

## Saver net yield

| Step | Calculation | Result |
|---|---|---|
| Yield on vault assets | 3.5% × (1 − 8% buffer) | 3.22% |
| Performance fee | 10% × 3.22% | 0.32% |
| **Saver net, base** | 3.22% − 0.32% | **~2.9%** |
| Sponsor campaign | 0.5 cents per $1 held 90+ days, one 90-day campaign a year (assumption) | +0.5 pp |
| **Saver net, held 90+ days during a campaign** | 2.9% + 0.5 pp | **~3.4%** |

Not counted (so the figures are on the low side): the rewards funded by the reserve's 5% (up to ~0.16 pp, shared
by savers who keep their balance) and the exit fees and `buy_ustry` spread, which stay in the vault and raise the
share price for everyone who stays.

## Protocol revenue

| Scenario | Revenue (bps of TVL a year) | How |
|---|---|---|
| On-chain only, as coded | **~16 bps** | treasury half of the performance fee: 5% × 3.22% |
| On-chain only, planning model | ~19–23 bps | assumed the exit fee and the `buy_ustry` spread also went to the protocol |
| With partnerships | ~46–52 bps | planning estimate: on-chain revenue plus partner fees. **No partnership is signed.** |

**Code check.** In the current contract the 10 bps exit fee and the 15 bps `buy_ustry` spread stay in the vault (see
the `Config` comments in `config.rs`): they raise the share price for the savers who stay and are not protocol
revenue. The code-accurate on-chain figure is therefore ~16 bps. The planning model's 19–23 bps would need a fee
switch that sends those two fees to the treasury; that is a product decision, not built.

## Break-even TVL

Break-even TVL = yearly operating cost ÷ revenue rate.

The planning notes give a break-even of ~$24M at 19–23 bps, which implies an operating cost of roughly **$45–55k a
year** (the notes do not itemize it; treat it as an assumption).

| Scenario | Revenue rate | Break-even TVL at ~$45–55k a year |
|---|---|---|
| On-chain only, as coded | ~16 bps | **~$28–34M** |
| On-chain only, planning model | ~19–23 bps | ~$24M |
| With partnerships (unsigned) | ~46–52 bps | **~$7–10M** (the planning figure; the lower end implies a lower cost) |

## Sponsor offer (pilot proposal, not signed)

| Term | Value |
|---|---|
| Sponsor | the issuer (Etherfuse) or a partner |
| Duration | 90 days |
| Budget | $5,000 cap, held in escrow (`fund_epoch` deposits it into the vault) |
| Pays | 0.5 cents per $1 of USTRY held 90+ days |
| Coverage | $5,000 ÷ $0.005 = up to $1M of USTRY held for the full 90 days |
| Unspent budget | returned to the sponsor (`close_epoch`) |

## Bot economics: fixed bonus vs balance × time

Assumptions (the same defaults as the interactive calculator on [/usage](https://rwasplash.vercel.app/usage)):
1,000 bot accounts, $50 deposited per account, an $8,000 campaign budget, $0.20 setup cost per account (fees and the
account reserve), plus one 10 bps exit fee per account.

| | Fixed $5 sign-up bonus | RWASplash: balance × time |
|---|---|---|
| Cost per bot account | $0.20 + $50 × 0.1% = $0.25 | $0.25 |
| Reward per bot account | $5 | proportional to $50 × days held |
| Return on cost | ($5 − $0.25) ÷ $0.25 = **~19×** | the same as one account holding $50,000 |
| Share of an $8,000 pool taken by 1,000 bots | $5,000 ÷ $8,000 = **~62%** | their share of all capital × time |
| Gain from splitting one balance over many accounts | each account is a new $5 | **zero**; every extra account only adds cost |

Under balance × time, a bot earns exactly what the same capital would earn in one account, so splitting is pure
cost. The contract test `splitting_a_balance_over_accounts_earns_the_same` (`contracts/vault/src/test.rs`) checks
this: one account holding 2,000 USDC, two accounts holding 1,000 each, and an account that splits its shares by
transfer all earn the same reward per share.
Rewards are counted over user shares only: the vault's own shares, the reserve, the queue escrow, the dead shares and
the treasury earn nothing.
