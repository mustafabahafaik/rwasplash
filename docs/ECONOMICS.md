# Economics

Every figure on this page is an estimate built on the assumptions listed with it. It is not a forecast and not
investment advice. The protocol parameters (buffer, fees, spread) are read from the vault contract
(`contracts/vault/src/config.rs`); the market inputs are assumptions.

## Inputs

| Input | Value | Source |
|---|---|---|
| USTRY yield | 3.5% a year | **Assumption**, taken from the [Etherfuse stablebonds page](https://www.etherfuse.com/stablebonds), which showed "~3.5%" on 2026-12-15 (its [USTRY page](https://www.etherfuse.com/products/stablebonds/ustry) showed 3.47%, and a token price up 3.03% over the past year). The rate changes over time. |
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

## Saver's estimated return, not guaranteed

| Step | Calculation | Result |
|---|---|---|
| Yield on vault assets | 3.5% × (1 − 8% buffer) | 3.22% |
| Performance fee | 10% × 3.22% | 0.32% |
| **Saver, from NAV** | 3.22% − 0.32% | **~2.9% a year** |
| Compared with holding USTRY directly | 2.9% ÷ 3.5% | **~83%** |

A saver keeps about 83% of the direct USTRY yield. The other ~17% pays for the cash buffer behind instant USDC exits
(8% of assets earns nothing) and for the 10% performance fee. Someone who can do the issuer's KYC and run a wallet
earns more by holding USTRY directly.

Campaign rewards are shown separately and are not part of the ~2.9%: they are a limited sponsor budget, see the sponsor
offer below.

Not counted (so the figures are on the low side): the rewards funded by the reserve's 5% (up to ~0.16 pp, shared
by savers who keep their balance) and the exit fees and `buy_ustry` spread, which stay in the vault and raise the
share price for everyone who stays.

## Protocol revenue

| Scenario | Revenue (bps of TVL a year) | How |
|---|---|---|
| On-chain only | **~16 bps** | treasury half of the performance fee: 5% × 3.22% |
| With partnerships | **~46–52 bps** | planning estimate: the ~16 bps plus ~30–36 bps of partner fees. **No partnership is signed.** |

The 10 bps exit fee and the 15 bps `buy_ustry` spread stay in the vault (see the `Config` comments in `config.rs`):
they raise the share price for the savers who stay and are not protocol revenue.

## Break-even TVL

Break-even TVL = yearly operating cost ÷ revenue rate.

The operating cost is assumed to be **$45–55k a year** (not itemized).

| Scenario | Revenue rate | Break-even TVL at ~$45–55k a year |
|---|---|---|
| On-chain only | ~16 bps | **~$28–34M** |
| With partnerships (unsigned) | ~46–52 bps | **~$9–12M** |

On-chain fees alone need more TVL than all USTRY on Stellar today; the business depends on distribution partnerships. For scale: about $11.9M of USTRY
was issued on Stellar on 2026-12-12 (Stellar mainnet Horizon).

## Sponsor offer (pilot proposal, not signed)

$5,000 streamed over 90 days to all savers in proportion to balance × time (≈0.5¢ per $1 at $1M average TVL). Rewards
vest over 90 days; withdrawing forfeits the unvested part, in proportion to the amount withdrawn.

| Term | Value |
|---|---|
| Sponsor | the issuer (Etherfuse) or a partner |
| Duration | 90 days |
| Budget | $5,000, deposited into the vault up front (`fund_epoch`) |
| Pays per $1 held for the full 90 days | $5,000 ÷ average TVL: 0.5¢ at $1M, 0.25¢ at $2M |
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
