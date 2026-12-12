# Passkey accounts (no wallet, no XLM)

On `/app`, **Continue with passkey (no wallet, no XLM)** creates a passkey (Windows Hello, Touch ID, Android, a
security key) and deploys an OpenZeppelin smart account for it: a `C...` address whose only signer is that passkey.
The next visit reconnects with the same passkey. Built with
[Smart Account Kit](https://www.npmjs.com/package/smart-account-kit) (OpenZeppelin `stellar-accounts` v0.8.0 account
WASM and the shared WebAuthn verifier on testnet) and
[OpenZeppelin Relayer Channels](https://www.npmjs.com/package/@openzeppelin/relayer-plugin-channels). The vault
contracts did not change: they call `user.require_auth()`, which a smart account satisfies with a passkey signature.

- **No XLM, ever.** The browser signs only the authorization entries; it posts `{ func, auth }` to our `/api/relay`,
  which submits through Channels (testnet), and Channels pays the fee. Deposits, instant withdraw, queue
  request/process/claim, `claim_rewards` and `release` all go this way, so a user can always get their money out.
- **What the relayer will sponsor** (anything else gets 403): calls to *our vault* whose auth entries are all
  `C...` smart-account credentials rooted in that same vault call, and the creation of a smart account from the
  OpenZeppelin account WASM above. Signed envelopes and source-account auth are refused. Rate limit: one call per
  smart account per 20 s (account creation: one per 20 s in total).
- **Get test USDC** mints straight to a `C...` address: contracts need no trustline and no friendbot.
- **Setup:** put a Channels testnet key in `web/.env.local` (and in Vercel) as `CHANNELS_API_KEY` (server only, never
  `NEXT_PUBLIC_`); get one from `https://channels.openzeppelin.com/testnet/gen`.
- **Test:** `cd web; node scripts/passkey-e2e.mjs [https://rwasplash.vercel.app] [--all]` runs the whole path against a
  running server with a software P-256 authenticator in place of Windows Hello: new smart account, test USDC,
  deposit 100, instant withdraw 10 (`--all`: also queue request, process, claim, `claim_rewards`, `release`), each
  with an explorer link. Last runs: 9/9 against localhost and 9/9 against https://rwasplash.vercel.app (2026-12-12).
- **Limits:** a passkey belongs to one domain, so one made on `localhost` does not work on `rwasplash.vercel.app`.
  Smart Account Kit and the account contracts are unaudited; on mainnet the sponsor would need abuse controls
  beyond a rate limit.

## Files

| File | Role |
|---|---|
| [`web/src/lib/passkey.ts`](../web/src/lib/passkey.ts) | Smart Account Kit wrapper: create, reconnect, sign and submit |
| [`web/src/components/PasskeyButton.tsx`](../web/src/components/PasskeyButton.tsx) | "Continue with passkey" |
| [`web/src/app/api/relay/route.ts`](../web/src/app/api/relay/route.ts) | allowlist, rate limit, submission through Channels |
| [`web/src/lib/vaultTx.ts`](../web/src/lib/vaultTx.ts) | sends vault calls from `C...` accounts through the relay |
| [`web/scripts/passkey-e2e.mjs`](../web/scripts/passkey-e2e.mjs) | end-to-end check with a software authenticator |

