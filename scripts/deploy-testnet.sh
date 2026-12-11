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
# Secret key of an identity, for server-only web/.env.local entries. Never printed.
secret() {
  local s; s="$(stellar keys show "$1" | tail -n 1 | tr -d '\r')"
  [[ "$s" =~ ^S[A-Z2-7]{55}$ ]] || { echo "ERROR: could not read the secret key of $1" >&2; exit 1; }
  printf '%s' "$s"
}
ensure_id() {
  if ! stellar keys address "$1" >/dev/null 2>&1; then
    echo "-> creating + funding identity: $1"
    stellar keys generate "$1" --network "$NET" --fund
  fi
}

echo "== 1/6 identities"
for id in deployer usdc-issuer ustry-issuer nav-updater demo-user sponsor; do ensure_id "$id"; done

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
# Update only the keys this script owns. Every other line (NEXT_PUBLIC_VAULT_ID
# from deploy-vault, your own additions, ...) is kept. If a token or oracle id
# changed, the old NEXT_PUBLIC_VAULT_ID points at the wrong vault: drop it.
# The secrets are server-only (faucet, demo controls) and go through the
# environment, not the command line.
ENV_FILE="$ROOT/web/.env.local"
touch "$ENV_FILE"
ENV_TMP="$(mktemp)"
# Plain assignments, so set -e stops the script if a key cannot be read.
USDC_ISSUER_SK="$(secret usdc-issuer)"
DEMO_ADMIN_SK="$(secret deployer)"
NAV_UPDATER_SK="$(secret nav-updater)"
SPONSOR_SK="$(secret sponsor)"
ENV_PAIRS="NEXT_PUBLIC_RPC_URL=https://soroban-testnet.stellar.org
NEXT_PUBLIC_NETWORK_PASSPHRASE=Test SDF Network ; September 2015
NEXT_PUBLIC_USDC_ID=$USDC_ID
NEXT_PUBLIC_USTRY_ID=$USTRY_ID
NEXT_PUBLIC_ETHERFUSE_ID=$EF_ID
USDC_ISSUER_SECRET=$USDC_ISSUER_SK
DEMO_ADMIN_SECRET=$DEMO_ADMIN_SK
NAV_UPDATER_SECRET=$NAV_UPDATER_SK
SPONSOR_SECRET=$SPONSOR_SK
DEMO_MODE=true" \
awk '
  BEGIN {
    n = split(ENVIRON["ENV_PAIRS"], pairs, "\n")
    for (i = 1; i <= n; i++) {
      k = pairs[i]; sub(/=.*/, "", k)
      val[k] = substr(pairs[i], length(k) + 2); order[i] = k
    }
  }
  {
    sub(/\r$/, "")
    line[++L] = $0
    if ($0 ~ /^[ \t]*[A-Za-z0-9_]+[ \t]*=/) {
      k = $0; sub(/^[ \t]*/, "", k); sub(/[ \t]*=.*/, "", k); key[L] = k
      v = $0; sub(/^[^=]*=/, "", v); gsub(/^[ \t]+|[ \t]+$/, "", v); prev[k] = v
    }
  }
  END {
    split("NEXT_PUBLIC_USDC_ID NEXT_PUBLIC_USTRY_ID NEXT_PUBLIC_ETHERFUSE_ID", ids, " ")
    stale = 0
    for (i in ids) if ((ids[i] in prev) && prev[ids[i]] != "" && prev[ids[i]] != val[ids[i]]) stale = 1
    for (i = 1; i <= L; i++) {
      k = (i in key) ? key[i] : ""
      if (k != "" && (k in val)) { if (!(k in done)) { print k "=" val[k]; done[k] = 1 }; continue }
      if (stale && k == "NEXT_PUBLIC_VAULT_ID") continue
      print line[i]
    }
    for (i = 1; i <= n; i++) if (!(order[i] in done)) print order[i] "=" val[order[i]]
    if (stale && ("NEXT_PUBLIC_VAULT_ID" in prev))
      print "!! token/oracle ids changed: removed the old NEXT_PUBLIC_VAULT_ID. Run the vault deploy again." > "/dev/stderr"
  }' "$ENV_FILE" > "$ENV_TMP"
mv "$ENV_TMP" "$ENV_FILE"
echo "== done. wrote web/.env.local"
