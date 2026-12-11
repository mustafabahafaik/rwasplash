# Day 1 (Windows): deploys mock USDC, mock USTRY and MockEtherfuse to Stellar testnet,
# wires them together, runs a smoke test and writes web\.env.local.
#
# Run from the repo root:
#   powershell -ExecutionPolicy Bypass -File scripts\deploy-testnet.ps1
#
# Re-running is safe: identities and asset contracts are reused.
# MockEtherfuse is deployed only on the first run. After that it is the USTRY
# admin and cannot be replaced (the SAC admin can only be changed by itself),
# so later runs reuse it, keep its current NAV and skip the one-time wiring.

$Net  = "testnet"
$Root = Split-Path -Parent $PSScriptRoot

function Fail($msg) { Write-Host "ERROR: $msg" -ForegroundColor Red; exit 1 }
function Step($msg) { Write-Host ""; Write-Host "== $msg" -ForegroundColor Cyan }
function Check($what) { if ($LASTEXITCODE -ne 0) { Fail $what } }
function Addr($name) { (& stellar keys address $name 2>$null | Select-Object -Last 1).Trim() }

function Ensure-Identity($name) {
    & stellar keys address $name *> $null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "-> creating identity: $name"
        & stellar keys generate $name
        Check "could not create identity $name"
    }
    Write-Host "-> funding $name (an 'already funded' error here is fine)"
    & stellar keys fund $name --network $Net *> $null
}

function Deploy-Sac($asset, $alias) {
    $id = & stellar contract asset deploy --asset $asset --source deployer --network $Net --alias $alias 2>$null | Select-Object -Last 1
    if ($LASTEXITCODE -ne 0 -or -not $id) {
        # Already deployed earlier: just look up its id.
        $id = & stellar contract id asset --asset $asset --network $Net | Select-Object -Last 1
    }
    if (-not $id) { Fail "could not get contract id for $asset" }
    return $id.Trim()
}

# ------------------------------------------------------------------
Step "1/6 identities"
foreach ($n in @("deployer", "usdc-issuer", "ustry-issuer", "nav-updater", "demo-user")) { Ensure-Identity $n }
$Deployer   = Addr "deployer"
$UsdcIssuer = Addr "usdc-issuer"
$UstryIssuer= Addr "ustry-issuer"
$NavUpdater = Addr "nav-updater"
$DemoUser   = Addr "demo-user"

# ------------------------------------------------------------------
Step "2/6 build contracts (demo features ON, testnet only)"
Push-Location (Join-Path $Root "contracts")
& stellar contract build --features demo
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) { Fail "contract build failed" }

$Wasm = Get-ChildItem -Path (Join-Path $Root "contracts\target") -Recurse -Filter "mock_etherfuse.wasm" |
    Where-Object { $_.FullName -match "\\release\\mock_etherfuse\.wasm$" } |
    Select-Object -First 1
if (-not $Wasm) { Fail "mock_etherfuse.wasm not found under contracts\target" }
Write-Host "   wasm: $($Wasm.FullName)"

# ------------------------------------------------------------------
Step "3/6 asset contracts (SAC) for mock USDC and mock USTRY"
$UsdcAsset  = "USDC:$UsdcIssuer"
$UstryAsset = "USTRY:$UstryIssuer"
$UsdcId  = Deploy-Sac $UsdcAsset  "usdc"
$UstryId = Deploy-Sac $UstryAsset "ustry"
Write-Host "   USDC  $UsdcId"
Write-Host "   USTRY $UstryId"

# ------------------------------------------------------------------
Step "4/6 MockEtherfuse (NAV 1.07)"
$UstryAdmin = & stellar contract invoke --id $UstryId --source deployer --network $Net '--' admin 2>$null | Select-Object -Last 1
Check "could not read USTRY admin"
$UstryAdmin = $UstryAdmin.Trim().Trim('"')

if ($UstryAdmin -eq $UstryIssuer) {
    $EfId = & stellar contract deploy --wasm $Wasm.FullName --source deployer --network $Net --alias mock-etherfuse '--' `
        --admin $Deployer `
        --nav_updater $NavUpdater `
        --usdc $UsdcId `
        --ustry $UstryId `
        --initial_nav 10700000 | Select-Object -Last 1
    Check "MockEtherfuse deploy failed"
    $EfId = $EfId.Trim()
    $FreshDeploy = $true
} else {
    # USTRY is already administered by an earlier MockEtherfuse: reuse it.
    $EfUstry = & stellar contract invoke --id $UstryAdmin --source deployer --network $Net '--' ustry 2>$null | Select-Object -Last 1
    if ($LASTEXITCODE -ne 0 -or -not $EfUstry -or $EfUstry.Trim().Trim('"') -ne $UstryId) {
        Fail "USTRY admin $UstryAdmin is not a MockEtherfuse for this USTRY; cannot continue"
    }
    $EfId = $UstryAdmin
    $FreshDeploy = $false
    & stellar contract alias add mock-etherfuse --id $EfId --network $Net --overwrite *> $null
    Write-Host "-> reusing existing MockEtherfuse (it already is the USTRY admin; NAV is kept)"
}
Write-Host "   MockEtherfuse $EfId"

# ------------------------------------------------------------------
Step "5/6 wiring"
if ($FreshDeploy) {
    Write-Host "-> MockEtherfuse becomes the USTRY admin (so it can mint on subscribe)"
    & stellar contract invoke --id $UstryId --source ustry-issuer --network $Net '--' set_admin --new_admin $EfId
    Check "set_admin failed"

    Write-Host "-> 1,000,000 USDC redemption reserve for MockEtherfuse"
    & stellar contract invoke --id $UsdcId --source usdc-issuer --network $Net '--' mint --to $EfId --amount 10000000000000
    Check "reserve mint failed"
} else {
    Write-Host "-> already wired on the first run, skipping set_admin and reserve mint"
}

Write-Host "-> trustlines for demo-user (a classic G account needs them to hold the assets)"
& stellar tx new change-trust --source demo-user --line $UsdcAsset --network $Net
$trustOk = ($LASTEXITCODE -eq 0)
& stellar tx new change-trust --source demo-user --line $UstryAsset --network $Net
$trustOk = $trustOk -and ($LASTEXITCODE -eq 0)

# ------------------------------------------------------------------
Step "6/6 smoke test"
Write-Host "-> nav:"
& stellar contract invoke --id $EfId --source demo-user --network $Net '--' nav
Check "nav read failed"

if ($trustOk) {
    & stellar contract invoke --id $UsdcId --source usdc-issuer --network $Net '--' mint --to $DemoUser --amount 10000000000
    Check "demo-user USDC mint failed"
    Write-Host "-> subscribe 107 USDC, USTRY minted:"
    & stellar contract invoke --id $EfId --source demo-user --network $Net '--' subscribe --user $DemoUser --usdc_amount 1070000000
    Check "subscribe failed"
} else {
    Write-Host "!! trustlines could not be added, skipping the subscribe test (contracts are still deployed)" -ForegroundColor Yellow
}

# ------------------------------------------------------------------
$EnvFile = Join-Path $Root "web\.env.local"
@(
    "NEXT_PUBLIC_RPC_URL=https://soroban-testnet.stellar.org",
    "NEXT_PUBLIC_NETWORK_PASSPHRASE=Test SDF Network ; September 2015",
    "NEXT_PUBLIC_USDC_ID=$UsdcId",
    "NEXT_PUBLIC_USTRY_ID=$UstryId",
    "NEXT_PUBLIC_ETHERFUSE_ID=$EfId"
) | Set-Content -Path $EnvFile -Encoding ascii

Write-Host ""
Write-Host "DONE. Wrote $EnvFile" -ForegroundColor Green
Write-Host "Restart the web app (Ctrl+C, then npm run dev) to see the live NAV."
