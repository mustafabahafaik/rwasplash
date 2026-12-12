# One command, full clean testnet deploy with the demo clock at +0.
#
# Run from the repo root:
#   powershell -ExecutionPolicy Bypass -File scripts\fresh-deploy.ps1
#
# What it does, in order:
#   1. backs up web\.env.local to web\.env.local.bak-<yyyyMMdd-HHmmss>
#   2. scripts\deploy-testnet.ps1 -Fresh : new usdc-issuer, ustry-issuer and
#      demo-user keys, new mock USDC / USTRY asset contracts, new MockEtherfuse
#      (NAV 1.07, demo clock +0)
#   3. scripts\deploy-vault.ps1 -Fresh   : trustlines for the kept identities,
#      new vault, 50,000 USDC seed (daily instant-exit cap 2 % = ~1,000 USDC,
#      ~250 per user, enough for several judges), outside-buyer ready for buy_ustry
#   4. scripts\refresh-nav.ps1           : NAV stamped now, vault sync_nav
#   5. sponsor opens a 1,000 USDC, 30-day reward campaign (fund_epoch)
#   6. writes the public ids to deployments\testnet.json (no secrets) and
#      rewrites the README "Deployed contracts" block from it
#   7. smoke test that does NOT move the clock: demo clock +0, mode Normal,
#      demo-user deposits 10 USDC and withdraws 1 USDC instantly
#   8. prints the NAMES (never the values) of web\.env.local keys that changed
#   9. scripts\extend-ttl.ps1            : contract instances and code live 60 days
#
# The old contracts stay on testnet; nothing points at them any more.
# Do not run scripts\e2e-testnet.ps1 after this before the video: it moves
# the demo clock 60 days ahead.

$Net  = "testnet"
$Root = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $Root "web\.env.local"
$Unit = [int64]10000000   # 7 decimals
$SeedUsdc = 50000
$Inv  = [System.Globalization.CultureInfo]::InvariantCulture

function Stop-Deploy($msg) { Write-Host "ERROR: $msg" -ForegroundColor Red; exit 1 }
function Write-Step($msg) { Write-Host ""; Write-Host "== $msg" -ForegroundColor Cyan }
function Assert-Exit($what) { if ($LASTEXITCODE -ne 0) { Stop-Deploy $what } }

function Get-Address($name) {
    $a = & stellar keys address $name 2>$null | Select-Object -Last 1
    Assert-Exit "could not read address of identity $name"
    return "$a".Trim()
}

# Runs one of the other scripts in its own PowerShell and stops if it failed.
function Invoke-Script($file, [string[]]$params) {
    $path = Join-Path $PSScriptRoot $file
    & powershell -NoProfile -ExecutionPolicy Bypass -File $path @params
    if ($LASTEXITCODE -ne 0) { Stop-Deploy "$file failed (exit $LASTEXITCODE)" }
}

# Ordinal map and -cmatch: a Turkish system culture breaks -match on 'I'.
function Read-EnvMap($path) {
    $map = New-Object System.Collections.Hashtable ([System.StringComparer]::Ordinal)
    if (Test-Path $path) {
        foreach ($line in Get-Content -Path $path) {
            if ($line -cmatch '^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$') { $map[$Matches[1]] = $Matches[2].Trim() }
        }
    }
    return $map
}

# `stellar contract invoke`, returns the last stdout line (the result) and
# sets $script:Ok. Never used with a secret in its arguments.
function Invoke-Contract($id, $source, [string[]]$fnArgs) {
    $out = & stellar contract invoke --id $id --source $source --network $Net '--' @fnArgs 2>$null | Select-Object -Last 1
    $script:Ok = ($LASTEXITCODE -eq 0)
    return "$out".Trim().Trim('"')
}

$script:Results = @()
function Write-Result($name, [bool]$pass, $detail) {
    if ($pass) { Write-Host "PASS  $name  $detail" -ForegroundColor Green }
    else { Write-Host "FAIL  $name  $detail" -ForegroundColor Red }
    $script:Results += [pscustomobject]@{ Name = $name; Pass = $pass }
}

# ------------------------------------------------------------------
Write-Step "1/9 back up web\.env.local"
$Before = Read-EnvMap $EnvFile
if (Test-Path $EnvFile) {
    $Stamp = (Get-Date).ToString("yyyyMMdd-HHmmss", $Inv)
    $Backup = "$EnvFile.bak-$Stamp"
    Copy-Item -Path $EnvFile -Destination $Backup
    Write-Host "-> $Backup"
} else {
    Write-Host "-> no web\.env.local yet, nothing to back up"
}

# ------------------------------------------------------------------
Write-Step "2/9 mock USDC, mock USTRY and MockEtherfuse (-Fresh)"
Invoke-Script "deploy-testnet.ps1" @("-Fresh")

Write-Step "3/9 vault with $SeedUsdc USDC seed (-Fresh)"
Invoke-Script "deploy-vault.ps1" @("-Fresh", "-SeedUsdc", "$SeedUsdc")

Write-Step "4/9 NAV refresh"
Invoke-Script "refresh-nav.ps1" @()

# ------------------------------------------------------------------
$After   = Read-EnvMap $EnvFile
$VaultId = $After["NEXT_PUBLIC_VAULT_ID"]
$EfId    = $After["NEXT_PUBLIC_ETHERFUSE_ID"]
$UsdcId  = $After["NEXT_PUBLIC_USDC_ID"]
$UstryId = $After["NEXT_PUBLIC_USTRY_ID"]
foreach ($v in @($VaultId, $EfId, $UsdcId, $UstryId)) {
    if (-not $v -or $v -cnotmatch '^C[A-Z2-7]{55}$') { Stop-Deploy "web\.env.local is missing a contract id after the deploy" }
}

Write-Step "5/9 sponsor opens a 1,000 USDC, 30-day reward campaign"
$Sponsor = Get-Address "sponsor"
$Budget  = 1000 * $Unit
& stellar contract invoke --id $UsdcId --source usdc-issuer --network $Net '--' mint --to $Sponsor --amount $Budget
Assert-Exit "mint 1,000 USDC to sponsor failed"
& stellar contract invoke --id $VaultId --source sponsor --network $Net '--' fund_epoch --sponsor $Sponsor --usdc_amount $Budget --duration_secs 2592000
Assert-Exit "fund_epoch failed"
Write-Host "-> reward_info: $(Invoke-Contract $VaultId 'sponsor' @('reward_info'))"

# ------------------------------------------------------------------
Write-Step "6/9 deployments\testnet.json (public ids only)"
$DeployDir = Join-Path $Root "deployments"
if (-not (Test-Path $DeployDir)) { New-Item -ItemType Directory -Path $DeployDir | Out-Null }
$Info = [ordered]@{
    date           = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ", $Inv)
    network        = $Net
    vault          = $VaultId
    mock_etherfuse = $EfId
    usdc_sac       = $UsdcId
    ustry_sac      = $UstryId
    usdc_issuer    = (Get-Address "usdc-issuer")
    ustry_issuer   = (Get-Address "ustry-issuer")
}
$JsonFile = Join-Path $DeployDir "testnet.json"
$Info | ConvertTo-Json | Set-Content -Path $JsonFile -Encoding ascii
Write-Host "-> $JsonFile"
# README "Deployed contracts" block from the same file (commit README.md afterwards).
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "update-readme-contracts.ps1")
if ($LASTEXITCODE -ne 0) { Write-Host "WARNING: README contracts block not updated" -ForegroundColor Yellow }

# ------------------------------------------------------------------
Write-Step "7/9 smoke test (does not move the clock)"
$DemoUser = Get-Address "demo-user"

# Demo clock: MockEtherfuse.now() is ledger time + demo offset; the ledger
# follows wall-clock time within seconds, so the offset is now() - UTC now.
$OracleNow = Invoke-Contract $EfId "demo-user" @("now")
if ($script:Ok -and $OracleNow -cmatch '^[0-9]+$') {
    $Offset = [int64]$OracleNow - [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    $Days = [math]::Round($Offset / 86400.0, 2)
    Write-Result "demo clock +0" ([math]::Abs($Offset) -lt 3600) ("+{0} days (offset {1} s)" -f $Days.ToString($Inv), $Offset)
} else {
    Write-Result "demo clock +0" $false "could not read now()"
}

$Mode = Invoke-Contract $VaultId "demo-user" @("mode")
Write-Result "mode Normal" ($script:Ok -and $Mode -cmatch 'Normal') "mode=$Mode"

$Shares = Invoke-Contract $VaultId "demo-user" @("deposit", "--user", $DemoUser, "--usdc_amount", "$(10 * $Unit)", "--min_shares", "0")
$DepOk = $script:Ok -and $Shares -cmatch '^[0-9]+$' -and [decimal]$Shares -gt 0
Write-Result "deposit 10 USDC" $DepOk "shares=$Shares"

# Shares worth 1 USDC, then an instant exit of exactly those shares.
$One = Invoke-Contract $VaultId "demo-user" @("preview_deposit", "--usdc", "$Unit")
$Out = ""
if ($script:Ok -and $One -cmatch '^[0-9]+$') {
    $Out = Invoke-Contract $VaultId "demo-user" @("withdraw_instant", "--user", $DemoUser, "--shares", $One, "--min_out", "0")
}
$WOk = $script:Ok -and $Out -cmatch '^[0-9]+$' -and [decimal]$Out -gt 0
$Usdc = ""
if ($WOk) { $Usdc = ([decimal]$Out / $Unit).ToString("0.0000000", $Inv) }
Write-Result "instant withdraw 1 USDC" $WOk "shares=$One usdc_out=$Usdc"

# ------------------------------------------------------------------
Write-Step "8/9 web\.env.local keys whose value changed (names only)"
$Changed = New-Object System.Collections.Generic.List[string]
foreach ($k in (@($Before.Keys) + @($After.Keys))) {
    if ($Changed.Contains($k)) { continue }
    if (-not $Before.ContainsKey($k) -or -not $After.ContainsKey($k) -or ($Before[$k] -cne $After[$k])) { $Changed.Add($k) }
}
if ($Changed.Count -eq 0) { Write-Host "-> none" } else { $Changed | ForEach-Object { Write-Host "-> $_" } }
Write-Host "Copy the new values from web\.env.local into Vercel and redeploy (NEXT_PUBLIC_* are build-time)." -ForegroundColor Yellow

# ------------------------------------------------------------------
Write-Step "9/9 extend contract TTLs (60 days)"
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot "extend-ttl.ps1")
Write-Result "extend TTL" ($LASTEXITCODE -eq 0) ""

Write-Host ""
$Failed = @($script:Results | Where-Object { -not $_.Pass })
Write-Host ("Checks: {0}/{1} passed" -f ($script:Results.Count - $Failed.Count), $script:Results.Count)
Write-Host "Vault $VaultId"
Write-Host "https://stellar.expert/explorer/testnet/contract/$VaultId"
if ($Failed.Count -gt 0) { exit 1 }
Write-Host "DONE." -ForegroundColor Green
