# Deploys the RWASplash savings vault to Stellar testnet (demo build) and
# writes NEXT_PUBLIC_VAULT_ID into web\.env.local.
#
# Needs scripts\deploy-testnet.ps1 to have run first (mock USDC, mock USTRY,
# MockEtherfuse and web\.env.local).
#
# Run from the repo root:
#   powershell -ExecutionPolicy Bypass -File scripts\deploy-vault.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\deploy-vault.ps1 -SeedUsdc 0
#
# Every run deploys a NEW vault (new contract id; the alias is moved to it).
#
# Seed liquidity: the per-user instant-exit cap is 0.5 % of total assets
# (daily cap 2 %, divided by 4). With a single 100 USDC deposit a user could
# take only 0.50 USDC instantly, so by default the deployer deposits
# 10,000 USDC of mock USDC first. Pass -SeedUsdc 0 to skip.
#
# Sponsor: creates (once) and funds the "sponsor" identity and writes its
# secret as SPONSOR_SECRET (server-only) for the demo "Fund campaign" button.
#
# Outside buyer: creates (once) and funds the "outside-buyer" identity, a
# plain G account that is not a vault user. It gets USDC and USTRY trustlines
# and is topped up to -BuyerUsdc mock USDC, ready to call buy_ustry.
#
# -Fresh: after scripts\deploy-testnet.ps1 -Fresh made new mock assets, the
# kept identities (deployer, nav-updater, guardian, treasury, sponsor) get
# trustlines for the new USDC and USTRY. outside-buyer always gets them.

param(
    [int]$SeedUsdc = 10000,
    [int]$BuyerUsdc = 1000,
    [switch]$Fresh
)

$Net   = "testnet"
$Alias = "rwasplash-vault"
$Root  = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $Root "web\.env.local"
$Unit  = [int64]10000000   # 7 decimals

function Fail($msg) { Write-Host "ERROR: $msg" -ForegroundColor Red; exit 1 }
function Step($msg) { Write-Host ""; Write-Host "== $msg" -ForegroundColor Cyan }
function Check($what) { if ($LASTEXITCODE -ne 0) { Fail $what } }

function Addr($name) {
    $a = & stellar keys address $name 2>$null | Select-Object -Last 1
    Check "could not read address of identity $name"
    return $a.Trim()
}

function Ensure-Identity($name) {
    & stellar keys address $name *> $null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "-> creating identity: $name"
        & stellar keys generate $name
        Check "could not create identity $name"
    } else {
        Write-Host "-> identity exists: $name"
    }
    Write-Host "-> funding $name with friendbot"
    & stellar keys fund $name --network $Net
    Check "friendbot funding failed for $name"
}

# NOTE: always use -cmatch / -cnotmatch and ordinal keys here. The default
# -match is case-insensitive in the CURRENT CULTURE; on a Turkish system
# 'I' lowercases to a dotless i, so [A-Z] / [A-Za-z] stop matching any text
# that contains 'I' (e.g. "PUBLIC", "_ID" and most contract ids).
function Read-EnvFile($path) {
    if (-not (Test-Path $path)) { Fail "$path not found; run scripts\deploy-testnet.ps1 first" }
    $map = New-Object System.Collections.Hashtable ([System.StringComparer]::Ordinal)
    foreach ($line in Get-Content -Path $path) {
        if ($line -cmatch '^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$') { $map[$Matches[1]] = $Matches[2].Trim() }
    }
    return $map
}

function Secret($name) {
    $s = & stellar keys show $name 2>$null | Select-Object -Last 1
    if ($LASTEXITCODE -ne 0 -or -not $s -or $s.Trim() -cnotmatch '^S[A-Z2-7]{55}$') { Fail "could not read the secret key of $name" }
    return $s.Trim()
}

function Require-ContractId($map, $key) {
    $v = $map[$key]
    if (-not $v -or $v -cnotmatch '^C[A-Z2-7]{55}$') { Fail "$key missing or not a contract id in $EnvFile" }
    return $v
}

# ------------------------------------------------------------------
Step "1/7 identities (guardian, treasury, sponsor)"
foreach ($n in @("guardian", "treasury", "sponsor")) { Ensure-Identity $n }
$Deployer = Addr "deployer"
$Guardian = Addr "guardian"
$Treasury = Addr "treasury"
Write-Host "   admin    $Deployer"
Write-Host "   guardian $Guardian"
Write-Host "   treasury $Treasury"

# ------------------------------------------------------------------
Step "2/7 build vault (demo features ON, testnet only)"
Push-Location (Join-Path $Root "contracts")
& stellar contract build --package vault --features demo
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { Fail "vault build failed" }
$Wasm = Join-Path $Root "contracts\target\wasm32v1-none\release\vault.wasm"
if (-not (Test-Path $Wasm)) { Fail "vault.wasm not found at $Wasm" }

# ------------------------------------------------------------------
Step "3/7 read token and oracle ids from web\.env.local"
$EnvMap = Read-EnvFile $EnvFile
$UsdcId  = Require-ContractId $EnvMap "NEXT_PUBLIC_USDC_ID"
$UstryId = Require-ContractId $EnvMap "NEXT_PUBLIC_USTRY_ID"
$EfId    = Require-ContractId $EnvMap "NEXT_PUBLIC_ETHERFUSE_ID"
Write-Host "   USDC          $UsdcId"
Write-Host "   USTRY         $UstryId"
Write-Host "   MockEtherfuse $EfId"

if ($Fresh) {
    $Lines = @(("USDC:" + (Addr "usdc-issuer")), ("USTRY:" + (Addr "ustry-issuer")))
    foreach ($n in @("deployer", "nav-updater", "guardian", "treasury", "sponsor")) {
        foreach ($line in $Lines) {
            Write-Host "-> -Fresh: trustline $($line.Split(':')[0]) for $n"
            & stellar tx new change-trust --source $n --line $line --network $Net *> $null
            Check "trustline $line for $n failed"
        }
    }
}

# ------------------------------------------------------------------
Step "4/7 deploy vault (alias $Alias)"
$VaultId = & stellar contract deploy --wasm $Wasm --source deployer --network $Net --alias $Alias '--' `
    --admin $Deployer `
    --guardian $Guardian `
    --treasury $Treasury `
    --usdc $UsdcId `
    --ustry $UstryId `
    --oracle $EfId | Select-Object -Last 1
Check "vault deploy failed"
$VaultId = "$VaultId".Trim()
if ($VaultId -cnotmatch '^C[A-Z2-7]{55}$') { Fail "unexpected deploy output: $VaultId" }
Write-Host "   vault $VaultId"

# ------------------------------------------------------------------
Step "5/7 seed liquidity ($SeedUsdc USDC from deployer)"
if ($SeedUsdc -gt 0) {
    $Seed = [int64]$SeedUsdc * $Unit
    $UsdcAsset = "USDC:" + (Addr "usdc-issuer")

    Write-Host "-> USDC trustline for deployer"
    & stellar tx new change-trust --source deployer --line $UsdcAsset --network $Net
    Check "deployer USDC trustline failed"

    Write-Host "-> mint $SeedUsdc USDC to deployer"
    & stellar contract invoke --id $UsdcId --source usdc-issuer --network $Net '--' mint --to $Deployer --amount $Seed
    Check "seed USDC mint failed"

    Write-Host "-> sync_nav (deposits need a fresh accepted NAV)"
    & stellar contract invoke --id $VaultId --source deployer --network $Net '--' sync_nav
    Check "sync_nav failed"

    Write-Host "-> deployer deposits $SeedUsdc USDC"
    & stellar contract invoke --id $VaultId --source deployer --network $Net '--' deposit --user $Deployer --usdc_amount $Seed --min_shares 0
    Check "seed deposit failed"
} else {
    Write-Host "-> skipped (-SeedUsdc 0)"
}

# ------------------------------------------------------------------
Step "6/7 outside buyer (buy_ustry demo account)"
Ensure-Identity "outside-buyer"
$Buyer = Addr "outside-buyer"
Write-Host "   outside-buyer $Buyer"

# A G account needs trustlines before it can hold the classic assets
# behind the USDC and USTRY asset contracts.
Write-Host "-> USDC trustline for outside-buyer"
& stellar tx new change-trust --source outside-buyer --line ("USDC:" + (Addr "usdc-issuer")) --network $Net
Check "outside-buyer USDC trustline failed"
Write-Host "-> USTRY trustline for outside-buyer"
& stellar tx new change-trust --source outside-buyer --line ("USTRY:" + (Addr "ustry-issuer")) --network $Net
Check "outside-buyer USTRY trustline failed"

if ($BuyerUsdc -gt 0) {
    $Want = [int64]$BuyerUsdc * $Unit
    $Have = & stellar contract invoke --id $UsdcId --source outside-buyer --network $Net '--' balance --id $Buyer 2>$null | Select-Object -Last 1
    Check "could not read outside-buyer USDC balance"
    $Have = [int64]("$Have".Trim().Trim('"'))
    if ($Have -lt $Want) {
        $Top = $Want - $Have
        Write-Host "-> mint $($Top / $Unit) USDC to outside-buyer (top up to $BuyerUsdc)"
        & stellar contract invoke --id $UsdcId --source usdc-issuer --network $Net '--' mint --to $Buyer --amount $Top
        Check "outside-buyer USDC mint failed"
    } else {
        Write-Host "-> outside-buyer already holds $($Have / $Unit) USDC"
    }
}

# ------------------------------------------------------------------
Step "7/7 write NEXT_PUBLIC_VAULT_ID and SPONSOR_SECRET to web\.env.local"
# Only these keys are replaced (or appended); every other line is kept.
$EnvKeys = @("NEXT_PUBLIC_VAULT_ID", "SPONSOR_SECRET")
$EnvVals = New-Object System.Collections.Hashtable ([System.StringComparer]::Ordinal)
$EnvVals["NEXT_PUBLIC_VAULT_ID"] = $VaultId
$EnvVals["SPONSOR_SECRET"] = Secret "sponsor"
$Out = @()
$Written = New-Object System.Collections.Hashtable ([System.StringComparer]::Ordinal)
foreach ($line in Get-Content -Path $EnvFile) {
    if ($line -cmatch '^\s*([A-Za-z0-9_]+)\s*=' -and $EnvVals.ContainsKey($Matches[1])) {
        $k = $Matches[1]
        if (-not $Written.ContainsKey($k)) { $Out += "$k=$($EnvVals[$k])"; $Written[$k] = $true }
        continue
    }
    $Out += $line
}
foreach ($k in $EnvKeys) {
    if (-not $Written.ContainsKey($k)) { $Out += "$k=$($EnvVals[$k])" }
}
$Out | Set-Content -Path $EnvFile -Encoding ascii

Write-Host ""
Write-Host "DONE. Vault $VaultId" -ForegroundColor Green
Write-Host "https://stellar.expert/explorer/testnet/contract/$VaultId"
