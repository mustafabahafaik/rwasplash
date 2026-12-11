//! Interface of the NAV oracle / issuer (MockEtherfuse on testnet).
//! Declared here as a client so the vault does not link the mock's WASM.

use soroban_sdk::{contractclient, contracttype, Address, Env};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct NavData {
    /// USDC per 1 USTRY, scale 1e7.
    pub nav: i128,
    /// Clock time the NAV was published.
    pub as_of: u64,
}

#[allow(dead_code)]
#[contractclient(name = "OracleClient")]
pub trait Oracle {
    fn nav(env: Env) -> NavData;
    fn now(env: Env) -> u64;
    fn usdc(env: Env) -> Address;
    fn ustry(env: Env) -> Address;
    fn subscribe(env: Env, user: Address, usdc_amount: i128) -> i128;
    fn redeem(env: Env, user: Address, ustry_amount: i128) -> i128;
}
