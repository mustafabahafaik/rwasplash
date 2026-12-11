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

param(
    [int]$SeedUsdc = 10000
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

function Require-ContractId($map, $key) {
    $v = $map[$key]
    if (-not $v -or $v -cnotmatch '^C[A-Z2-7]{55}$') { Fail "$key missing or not a contract id in $EnvFile" }
    return $v
}

# ------------------------------------------------------------------
Step "1/6 identities (guardian, treasury)"
foreach ($n in @("guardian", "treasury")) { Ensure-Identity $n }
$Deployer = Addr "deployer"
$Guardian = Addr "guardian"
$Treasury = Addr "treasury"
Write-Host "   admin    $Deployer"
Write-Host "   guardian $Guardian"
Write-Host "   treasury $Treasury"

# ------------------------------------------------------------------
Step "2/6 build vault (demo features ON, testnet only)"
Push-Location (Join-Path $Root "contracts")
& stellar contract build --package vault --features demo
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { Fail "vault build failed" }
$Wasm = Join-Path $Root "contracts\target\wasm32v1-none\release\vault.wasm"
if (-not (Test-Path $Wasm)) { Fail "vault.wasm not found at $Wasm" }

# ------------------------------------------------------------------
Step "3/6 read token and oracle ids from web\.env.local"
$EnvMap = Read-EnvFile $EnvFile
$UsdcId  = Require-ContractId $EnvMap "NEXT_PUBLIC_USDC_ID"
$UstryId = Require-ContractId $EnvMap "NEXT_PUBLIC_USTRY_ID"
$EfId    = Require-ContractId $EnvMap "NEXT_PUBLIC_ETHERFUSE_ID"
Write-Host "   USDC          $UsdcId"
Write-Host "   USTRY         $UstryId"
Write-Host "   MockEtherfuse $EfId"

# ------------------------------------------------------------------
Step "4/6 deploy vault (alias $Alias)"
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
Step "5/6 seed liquidity ($SeedUsdc USDC from deployer)"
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
Step "6/6 write NEXT_PUBLIC_VAULT_ID to web\.env.local"
$Out = @()
$Found = $false
foreach ($line in Get-Content -Path $EnvFile) {
    if ($line -cmatch '^\s*NEXT_PUBLIC_VAULT_ID\s*=') {
        $Out += "NEXT_PUBLIC_VAULT_ID=$VaultId"
        $Found = $true
    } else {
        $Out += $line
    }
}
if (-not $Found) { $Out += "NEXT_PUBLIC_VAULT_ID=$VaultId" }
$Out | Set-Content -Path $EnvFile -Encoding ascii

Write-Host ""
Write-Host "DONE. Vault $VaultId" -ForegroundColor Green
Write-Host "https://stellar.expert/explorer/testnet/contract/$VaultId"
