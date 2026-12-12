// Public testnet constants for passkey smart accounts (OpenZeppelin smart
// account via Smart Account Kit). From the kit's demo/.env.example and
// docs/deployments-stellar-accounts-0.8-2026-10-25.md (stellar/smart-account-kit).
// Not secrets: the browser needs them to build and sign.

/** stellar-accounts v0.8.0 smart-account WASM, uploaded on testnet (not a singleton). */
export const ACCOUNT_WASM_HASH = "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1";
/** Deployed WebAuthn (secp256r1) verifier on testnet. */
export const WEBAUTHN_VERIFIER = "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";
/** Wallet id stored next to the address for passkey sessions. */
export const PASSKEY_WALLET_ID = "passkey";

/** Smart accounts are contracts: their addresses start with C. */
export const isContractAddress = (a: string | null | undefined) => !!a && a.startsWith("C");
