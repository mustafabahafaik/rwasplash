// NEXT_PUBLIC_* values are written into web/.env.local by scripts/deploy-testnet.ps1
// (tokens, MockEtherfuse) and scripts/deploy-vault.ps1 (vault).
export const config = {
  rpcUrl: process.env.NEXT_PUBLIC_RPC_URL ?? "https://soroban-testnet.stellar.org",
  networkPassphrase:
    process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE ?? "Test SDF Network ; September 2015",
  friendbotUrl: "https://friendbot.stellar.org",
  explorer: "https://stellar.expert/explorer/testnet",
  contracts: {
    usdc: process.env.NEXT_PUBLIC_USDC_ID ?? "",
    ustry: process.env.NEXT_PUBLIC_USTRY_ID ?? "",
    etherfuse: process.env.NEXT_PUBLIC_ETHERFUSE_ID ?? "",
    vault: process.env.NEXT_PUBLIC_VAULT_ID ?? "",
  },
};

/** USDC, USTRY and NAV use 7 decimals. */
export const DECIMALS = 7;
export const SCALE = 10 ** DECIMALS;
/** spUSD shares: 7 asset decimals + 3 virtual offset. */
export const SHARE_DECIMALS = 10;
