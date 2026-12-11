#!/usr/bin/env bash
# Day 1: deploys mock USDC, mock USTRY and MockEtherfuse to Stellar testnet,
# wires them together, runs a smoke test and writes web/.env.local.
#
# Needs: stellar-cli (v25.2.0+ for soroban-sdk v28), Rust with the wasm target
# that `stellar contract build` asks for. Re-running is safe: identities and
# asset contracts are reused. MockEtherfuse is deployed only on the first run;
# after that it is the USTRY admin and cannot be replaced, so later runs reuse
# it, keep its current NAV and skip the one-time wiring.
set -euo pipefail

NET="${NETWORK:-testnet}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

key() { stellar keys address "$1"; }
ensure_id() {
  if ! stellar keys address "$1" >/dev/null 2>&1; then
    echo "-> creating + funding identity: $1"
    stellar keys generate "$1" --network "$NET" --fund
  fi
}

echo "== 1/6 identities"
for id in deployer usdc-issuer ustry-issuer nav-updater demo-user; do ensure_id "$id"; done

echo "== 2/6 build contracts (demo features ON, testnet only)"
(cd "$ROOT/contracts" && stellar contract build --features demo)
WASM="$(ls "$ROOT"/contracts/target/wasm32*/release/mock_etherfuse.wasm | head -1)"
echo "   wasm: $WASM"

echo "== 3/6 asset contracts (SAC) for mock USDC and mock USTRY"
USDC_ASSET="USDC:$(key usdc-issuer)"
USTRY_ASSET="USTRY:$(key ustry-issuer)"
deploy_sac() {
  stellar contract asset deploy --asset "$1" --source deployer --network "$NET" --alias "$2" 2>/dev/null \
    || stellar contract id asset --asset "$1" --network "$NET"
}
USDC_ID="$(deploy_sac "$USDC_ASSET" usdc)"
USTRY_ID="$(deploy_sac "$USTRY_ASSET" ustry)"
echo "   USDC  $USDC_ID"
echo "   USTRY $USTRY_ID"

echo "== 4/6 MockEtherfuse (NAV 1.07)"
USTRY_ADMIN="$(stellar contract invoke --id "$USTRY_ID" --source deployer --network "$NET" -- admin 2>/dev/null | tr -d '"')"
if [ "$USTRY_ADMIN" = "$(key ustry-issuer)" ]; then
  EF_ID="$(stellar contract deploy --wasm "$WASM" --source deployer --network "$NET" --alias mock-etherfuse -- \
    --admin "$(key deployer)" \
    --nav_updater "$(key nav-updater)" \
    --usdc "$USDC_ID" \
    --ustry "$USTRY_ID" \
    --initial_nav 10700000)"
  FRESH=1
else
  # USTRY is already administered by an earlier MockEtherfuse: reuse it.
  EF_USTRY="$(stellar contract invoke --id "$USTRY_ADMIN" --source deployer --network "$NET" -- ustry 2>/dev/null | tr -d '"' || true)"
  if [ "$EF_USTRY" != "$USTRY_ID" ]; then
    echo "ERROR: USTRY admin $USTRY_ADMIN is not a MockEtherfuse for this USTRY" >&2; exit 1
  fi
  EF_ID="$USTRY_ADMIN"
  FRESH=0
  stellar contract alias add mock-etherfuse --id "$EF_ID" --network "$NET" --overwrite >/dev/null 2>&1 || true
  echo "-> reusing existing MockEtherfuse (it already is the USTRY admin; NAV is kept)"
fi
echo "   MockEtherfuse $EF_ID"

echo "== 5/6 wiring"
if [ "$FRESH" = 1 ]; then
  # MockEtherfuse becomes the USTRY admin so it can mint on subscribe.
  stellar contract invoke --id "$USTRY_ID" --source ustry-issuer --network "$NET" -- \
    set_admin --new_admin "$EF_ID" >/dev/null
  # 1,000,000 USDC redemption reserve (7 decimals).
  stellar contract invoke --id "$USDC_ID" --source usdc-issuer --network "$NET" -- \
    mint --to "$EF_ID" --amount 10000000000000 >/dev/null
else
  echo "-> already wired on the first run, skipping set_admin and reserve mint"
fi
# demo-user is a classic G account: it needs trustlines before holding the assets.
# (If your CLI has no `tx new`, add the trustlines in Stellar Lab instead.)
stellar tx new change-trust --source demo-user --line "$USDC_ASSET" --network "$NET" >/dev/null || true
stellar tx new change-trust --source demo-user --line "$USTRY_ASSET" --network "$NET" >/dev/null || true
stellar contract invoke --id "$USDC_ID" --source usdc-issuer --network "$NET" -- \
  mint --to "$(key demo-user)" --amount 10000000000 >/dev/null   # 1,000 USDC

echo "== 6/6 smoke test"
echo -n "   nav: "
stellar contract invoke --id "$EF_ID" --source demo-user --network "$NET" -- nav
echo -n "   subscribe 107 USDC -> USTRY minted: "
stellar contract invoke --id "$EF_ID" --source demo-user --network "$NET" -- \
  subscribe --user "$(key demo-user)" --usdc_amount 1070000000

mkdir -p "$ROOT/web"
cat > "$ROOT/web/.env.local" <<EOF
NEXT_PUBLIC_RPC_URL=https://soroban-testnet.stellar.org
NEXT_PUBLIC_NETWORK_PASSPHRASE=Test SDF Network ; September 2015
NEXT_PUBLIC_USDC_ID=$USDC_ID
NEXT_PUBLIC_USTRY_ID=$USTRY_ID
NEXT_PUBLIC_ETHERFUSE_ID=$EF_ID
EOF
echo "== done. wrote web/.env.local"
