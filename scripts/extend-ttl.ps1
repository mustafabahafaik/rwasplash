# Extends the time to live (TTL) of the testnet demo's ledger entries so the
# contracts keep working for weeks without anyone touching them:
#   - contract instances: vault, MockEtherfuse, USDC SAC, USTRY SAC
#   - contract code (WASM): vault and MockEtherfuse (SACs are built in)
#
# Target: 60 days of ledgers (17,280 ledgers a day at 5 s), capped at the
# network's max_entry_ttl if that is lower. The contracts themselves extend
# entries they touch to 30 days when fewer than 7 are left; they never
# shorten a longer TTL. Per-user entries (balances, queue items, vesting)
# are extended by the contracts on access.
#
# Run from the repo root (also called at the end of scripts\fresh-deploy.ps1):
#   powershell -ExecutionPolicy Bypass -File scripts\extend-ttl.ps1
#   powershell -ExecutionPolicy Bypass -File scripts\extend-ttl.ps1 -Days 90

param([int]$Days = 60)

$Net  = "testnet"
$Root = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $Root "web\.env.local"
$LedgersPerDay = 17280

function Stop-Extend($msg) { Write-Host "ERROR: $msg" -ForegroundColor Red; exit 1 }
function Write-Step($msg) { Write-Host ""; Write-Host "== $msg" -ForegroundColor Cyan }

# Ordinal map and -cmatch: a Turkish system culture breaks -match on 'I'.
function Read-EnvMap($path) {
    if (-not (Test-Path $path)) { Stop-Extend "$path not found; deploy first" }
    $map = New-Object System.Collections.Hashtable ([System.StringComparer]::Ordinal)
    foreach ($line in Get-Content -Path $path) {
        if ($line -cmatch '^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$') { $map[$Matches[1]] = $Matches[2].Trim() }
    }
    return $map
}

function Get-ContractId($map, $key) {
    $v = $map[$key]
    if (-not $v -or $v -cnotmatch '^C[A-Z2-7]{55}$') { Stop-Extend "$key missing or not a contract id in $EnvFile" }
    return $v
}

function Get-LatestLedger {
    $j = & stellar ledger latest --network $Net --output json 2>$null
    if ($LASTEXITCODE -ne 0) { Stop-Extend "could not read the latest ledger" }
    return [int64](($j | Out-String) | ConvertFrom-Json).sequence
}

$script:Results = @()
# Runs one `stellar contract extend` and checks the new TTL ledger it prints.
function Invoke-Extend($label, [string[]]$target) {
    $out = & stellar contract extend @target --ledgers-to-extend $script:Ledgers --source deployer --network $Net --ttl-ledger-only 2>$null | Select-Object -Last 1
    $code = $LASTEXITCODE
    $ttl = "$out".Trim()
    $pass = ($code -eq 0) -and ($ttl -cmatch '^[0-9]+$') -and (([int64]$ttl - $script:Latest) -ge ($script:Ledgers - 100))
    $daysLeft = ""
    if ($ttl -cmatch '^[0-9]+$') {
        $daysLeft = ([math]::Round(([int64]$ttl - $script:Latest) / $LedgersPerDay, 1)).ToString([System.Globalization.CultureInfo]::InvariantCulture)
    }
    if ($pass) { Write-Host ("PASS  {0,-24} live until ledger {1} (~{2} days)" -f $label, $ttl, $daysLeft) -ForegroundColor Green }
    else { Write-Host ("FAIL  {0,-24} exit {1}, output '{2}'" -f $label, $code, $ttl) -ForegroundColor Red }
    $script:Results += [pscustomobject]@{ Name = $label; Pass = $pass }
}

# ------------------------------------------------------------------
Write-Step "1/3 ids and network limits"
$EnvMap  = Read-EnvMap $EnvFile
$VaultId = Get-ContractId $EnvMap "NEXT_PUBLIC_VAULT_ID"
$EfId    = Get-ContractId $EnvMap "NEXT_PUBLIC_ETHERFUSE_ID"
$UsdcId  = Get-ContractId $EnvMap "NEXT_PUBLIC_USDC_ID"
$UstryId = Get-ContractId $EnvMap "NEXT_PUBLIC_USTRY_ID"

$Settings = & stellar network settings --network $Net --output json 2>$null
if ($LASTEXITCODE -ne 0) { Stop-Extend "could not read network settings" }
$MaxTtl = $null
foreach ($e in (($Settings | Out-String) | ConvertFrom-Json).updated_entry) {
    if ($e.state_archival) { $MaxTtl = [int64]$e.state_archival.max_entry_ttl }
}
if (-not $MaxTtl) { Stop-Extend "max_entry_ttl not found in network settings" }

$script:Ledgers = [int64]$Days * $LedgersPerDay
# A TTL cannot reach max_entry_ttl itself; stay a little below it.
if ($script:Ledgers -gt $MaxTtl - 10) { $script:Ledgers = $MaxTtl - 10 }
$script:Latest = Get-LatestLedger
Write-Host "   network max_entry_ttl $MaxTtl ledgers (~$([math]::Floor($MaxTtl / $LedgersPerDay)) days)"
Write-Host "   extending to $($script:Ledgers) ledgers (~$([math]::Floor($script:Ledgers / $LedgersPerDay)) days) from ledger $($script:Latest)"

# ------------------------------------------------------------------
Write-Step "2/3 contract instances"
Invoke-Extend "vault instance" @("--id", $VaultId)
Invoke-Extend "MockEtherfuse instance" @("--id", $EfId)
Invoke-Extend "USDC SAC instance" @("--id", $UsdcId)
Invoke-Extend "USTRY SAC instance" @("--id", $UstryId)

# ------------------------------------------------------------------
Write-Step "3/3 contract code (the WASM the deployed contracts run)"
$Tmp = Join-Path ([System.IO.Path]::GetTempPath()) "rwasplash-extend"
if (-not (Test-Path $Tmp)) { New-Item -ItemType Directory -Path $Tmp | Out-Null }
foreach ($c in @(@("vault code", $VaultId), @("MockEtherfuse code", $EfId))) {
    $wasm = Join-Path $Tmp "$($c[1]).wasm"
    & stellar contract fetch --id $c[1] --network $Net --out-file $wasm 2>$null
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path $wasm)) {
        Write-Host "FAIL  $($c[0]): could not fetch the deployed WASM" -ForegroundColor Red
        $script:Results += [pscustomobject]@{ Name = $c[0]; Pass = $false }
        continue
    }
    Invoke-Extend $c[0] @("--wasm", $wasm)
}

# ------------------------------------------------------------------
$Failed = @($script:Results | Where-Object { -not $_.Pass })
Write-Host ""
Write-Host ("TTL extend: {0}/{1} passed" -f ($script:Results.Count - $Failed.Count), $script:Results.Count)
if ($Failed.Count -gt 0) { exit 1 }
Write-Host "PASS" -ForegroundColor Green
