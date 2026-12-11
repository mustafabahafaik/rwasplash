// NEXT_PUBLIC_* values are written by scripts/deploy-testnet.sh into web/.env.local.
export const config = {
  rpcUrl: process.env.NEXT_PUBLIC_RPC_URL ?? "https://soroban-testnet.stellar.org",
  networkPassphrase:
    process.env.NEXT_PUBLIC_NETWORK_PASSPHRASE ?? "Test SDF Network ; September 2015",
  explorer: "https://stellar.expert/explorer/testnet",
  contracts: {
    usdc: process.env.NEXT_PUBLIC_USDC_ID ?? "",
    ustry: process.env.NEXT_PUBLIC_USTRY_ID ?? "",
    etherfuse: process.env.NEXT_PUBLIC_ETHERFUSE_ID ?? "",
  },
};

export const DECIMALS = 7;
export const SCALE = 10 ** DECIMALS;
