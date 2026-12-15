// NEXT_PUBLIC_* values are written into web/.env.local by scripts/deploy-testnet.ps1
// (tokens, MockEtherfuse) and scripts/deploy-vault.ps1 (vault).
// trim(): a value pasted or piped into Vercel can end with a newline, which is an invalid contract id.
export const config = {
  rpcUrl: process.env.NEXT_PUBLIC_RPC_URL?.trim() ?? "https://soroban-testnet.stellar.org",
  networkPassphrase:
    process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE?.trim() ?? "Test SDF Network ; September 2015",
  friendbotUrl: "https://friendbot.stellar.org",
  explorer: "https://stellar.expert/explorer/testnet",
  contracts: {
    usdc: process.env.NEXT_PUBLIC_USDC_ID?.trim() ?? "",
    ustry: process.env.NEXT_PUBLIC_USTRY_ID?.trim() ?? "",
    etherfuse: process.env.NEXT_PUBLIC_ETHERFUSE_ID?.trim() ?? "",
    vault: process.env.NEXT_PUBLIC_VAULT_ID?.trim() ?? "",
  },
};

/** USDC, USTRY and NAV use 7 decimals. */
export const DECIMALS = 7;
export const SCALE = 10 ** DECIMALS;
/** spUSD shares: 7 asset decimals + 3 virtual offset. */
export const SHARE_DECIMALS = 10;
