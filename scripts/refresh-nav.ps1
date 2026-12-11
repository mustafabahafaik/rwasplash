# Keeps the testnet vault's NAV fresh: the nav-updater re-posts the
# MockEtherfuse's CURRENT NAV value with as_of = now, then the vault syncs.
# The vault blocks deposits and instant exits when its accepted NAV is older
# than 36 h, so run this before a demo (or any time the NAV went stale).
#
# Run from the repo root:
#   powershell -ExecutionPolicy Bypass -File scripts\refresh-nav.ps1
#
# Note: this re-posts whatever the oracle shows. If the oracle still shows
# a value the vault refused (e.g. the 1.31 attack), re-posting it is refused
# again; the script prints a warning in that case.

$Net = "testnet"
$Root = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $Root "web\.env.local"

function Fail($msg) { Write-Host "ERROR: $msg" -ForegroundColor Red; exit 1 }
function Step($msg) { Write-Host ""; Write-Host "== $msg" -ForegroundColor Cyan }
function Check($what) { if ($LASTEXITCODE -ne 0) { Fail $what } }

# Use -cmatch and an ordinal hashtable: on a Turkish system culture the
# default case-insensitive -match fails on any text containing 'I'.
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

# Runs `stellar contract invoke` and returns its last stdout line (the result).
function Invoke-Read($id, $source, $fn) {
    $out = & stellar contract invoke --id $id --source $source --network $Net '--' $fn 2>$null | Select-Object -Last 1
    Check "$fn failed on $id"
    return "$out".Trim()
}

# ------------------------------------------------------------------
Step "1/4 read ids from web\.env.local"
$EnvMap  = Read-EnvFile $EnvFile
$EfId    = Require-ContractId $EnvMap "NEXT_PUBLIC_ETHERFUSE_ID"
$VaultId = Require-ContractId $EnvMap "NEXT_PUBLIC_VAULT_ID"
Write-Host "   MockEtherfuse $EfId"
Write-Host "   vault         $VaultId"

# ------------------------------------------------------------------
Step "2/4 read oracle clock and NAV"
$Now = (Invoke-Read $EfId "nav-updater" "now").Trim('"')
if ($Now -cnotmatch '^[0-9]+$') { Fail "unexpected now() output: $Now" }
$NavJson = Invoke-Read $EfId "nav-updater" "nav"
$Nav = ($NavJson | ConvertFrom-Json)
$NavValue = "$($Nav.nav)"
if ($NavValue -cnotmatch '^[0-9]+$') { Fail "unexpected nav() output: $NavJson" }
Write-Host "   now    $Now"
Write-Host "   oracle nav $NavValue (as_of $($Nav.as_of))"

$VaultNav = (Invoke-Read $VaultId "nav-updater" "nav_info") | ConvertFrom-Json
if ("$($VaultNav.nav)" -cne $NavValue) {
    Write-Host "!! oracle NAV $NavValue differs from the vault's accepted NAV $($VaultNav.nav);" -ForegroundColor Yellow
    Write-Host "!! re-posting it will likely be rejected again (NavRejected)." -ForegroundColor Yellow
}

# ------------------------------------------------------------------
Step "3/4 nav-updater re-posts NAV $NavValue with as_of $Now"
if ([uint64]$Now -le [uint64]$Nav.as_of) {
    Write-Host "-> oracle NAV is already stamped with the current time, skipping set_nav"
} else {
    & stellar contract invoke --id $EfId --source nav-updater --network $Net '--' set_nav --nav $NavValue --as_of $Now
    Check "set_nav failed"
}

# ------------------------------------------------------------------
Step "4/4 vault sync_nav and nav_info"
& stellar contract invoke --id $VaultId --source nav-updater --network $Net '--' sync_nav
Check "sync_nav failed"

$Info = Invoke-Read $VaultId "nav-updater" "nav_info"
Write-Host ""
Write-Host "nav_info: $Info" -ForegroundColor Green
