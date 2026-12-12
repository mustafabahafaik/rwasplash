# End-to-end test of the deployed RWASplash testnet setup (no new deploys).
# Uses the contract ids in web\.env.local and the stellar-cli identities
# created by deploy-testnet.ps1 / deploy-vault.ps1 (deployer, usdc-issuer,
# nav-updater, guardian, sponsor, outside-buyer). Creates a fresh "e2e-user".
#
# Run from the repo root:
#   powershell -ExecutionPolicy Bypass -File scripts\e2e-testnet.ps1
#
# Steps (each prints PASS / FAIL):
#   a) refresh NAV            b) fresh e2e-user with 500 USDC
#   c) sponsor campaign       d) deposit 200 USDC
#   e) +30 days, NAV up       f) claim rewards into vesting
#   g) +30 days, release      h) instant withdraw 10 USDC
#   i) queue 30 USDC          j) outside-buyer buy_ustry 20 USDC
#   k) NAV attack rejected    l) guardian pause blocks deposits, not the queue
#
# NOTE: moves the shared demo clock forward 60 days per run. Testnet only.
# ASCII only (PowerShell 5.1). Always -cmatch and invariant-culture numbers:
# a Turkish system culture breaks -match on 'I' and parses "1.5" as 15.

$Net = "testnet"
$Root = Split-Path -Parent $PSScriptRoot
$EnvFile = Join-Path $Root "web\.env.local"
$Inv = [System.Globalization.CultureInfo]::InvariantCulture
$U = [decimal]10000000          # 7 decimals: USDC, USTRY, NAV
$S = [decimal]10000000000       # 10 decimals: spUSD shares
$Day = 86400

# ------------------------------------------------------------------ helpers

function Fail-Setup($msg) { Write-Host "SETUP ERROR: $msg" -ForegroundColor Red; exit 2 }

function Read-EnvFile($path) {
    if (-not (Test-Path $path)) { Fail-Setup "$path not found; run scripts\deploy-testnet.ps1 first" }
    $map = New-Object System.Collections.Hashtable ([System.StringComparer]::Ordinal)
    foreach ($line in Get-Content -Path $path) {
        if ($line -cmatch '^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$') { $map[$Matches[1]] = $Matches[2].Trim() }
    }
    return $map
}

function Require-ContractId($map, $key) {
    $v = $map[$key]
    if (-not $v -or $v -cnotmatch '^C[A-Z2-7]{55}$') { Fail-Setup "$key missing or not a contract id in $EnvFile" }
    return $v
}

function Addr($name) {
    $a = & stellar keys address $name 2>$null | Select-Object -Last 1
    if ($LASTEXITCODE -ne 0 -or -not $a) { throw "identity '$name' not found (run the deploy scripts first)" }
    return "$a".Trim()
}

# Throws (fails the current step) unless $cond is true.
function Need($cond, $msg) { if (-not $cond) { throw $msg } }

# "123" / 123 / "\"123\"" -> [decimal], invariant culture.
function Num($v) {
    $s = "$v".Trim().Trim('"')
    $d = [decimal]0
    if (-not [decimal]::TryParse($s, [System.Globalization.NumberStyles]::Float, $script:Inv, [ref]$d)) {
        throw "not a number: '$v'"
    }
    return $d
}

function Fmt($units, $scale) { return ([decimal]$units / $scale).ToString("0.0000###", $script:Inv) }
function Usd($units) { return (Fmt $units $script:U) }
function Spusd($units) { return (Fmt $units $script:S) }

$script:LastErr = ""

# stellar contract invoke. Returns the last stdout line (the result) or
# throws with the CLI error. -Send forces a send even when the simulation
# looks read-only (a rejected sync_nav only emits an event).
function Call {
    param([string]$Id, [string]$Source, [string]$Fn, [string[]]$FnArgs = @(), [switch]$Send, [switch]$MayFail)
    $errFile = [System.IO.Path]::GetTempFileName()
    if ($Send) {
        $out = & stellar contract invoke --id $Id --source $Source --network $Net --send=yes '--' $Fn @FnArgs 2> $errFile
    } else {
        $out = & stellar contract invoke --id $Id --source $Source --network $Net '--' $Fn @FnArgs 2> $errFile
    }
    $code = $LASTEXITCODE
    $script:LastErr = "" + (Get-Content -Path $errFile -Raw)
    Remove-Item -Path $errFile -ErrorAction SilentlyContinue
    if ($code -ne 0) {
        if ($MayFail) { return $null }
        $short = ($script:LastErr -split "`n" | Where-Object { $_ -cmatch 'rror' } | Select-Object -First 2) -join " "
        throw "$Fn failed (exit $code): $short"
    }
    return ("" + ($out | Select-Object -Last 1)).Trim()
}

function Json($s) { return ($s | ConvertFrom-Json) }

# Plain `stellar ...` command (keys, tx); throws on a non-zero exit code.
function Invoke-StellarCli {
    param([string[]]$CliArgs)
    $errFile = [System.IO.Path]::GetTempFileName()
    $out = & stellar @CliArgs 2> $errFile
    $code = $LASTEXITCODE
    $err = "" + (Get-Content -Path $errFile -Raw)
    Remove-Item -Path $errFile -ErrorAction SilentlyContinue
    if ($code -ne 0) { throw "stellar $($CliArgs[0]) $($CliArgs[1]) failed (exit $code): $err" }
    return $out
}

function Usdc-Balance($who) { return (Num (Call $UsdcId $who "balance" @("--id", (Addr $who)))) }
function Shares($who) { return (Num (Call $VaultId $who "balance" @("--account", (Addr $who)))) }
function Value-Of($shares) { return (Num (Call $VaultId "deployer" "value_of" @("--shares", "$shares"))) }
function Nav-Info { return (Json (Call $VaultId "deployer" "nav_info")) }

# Shares of $who worth at least $usdcUnits (gross), from its balance and value.
function Shares-For($who, $usdcUnits) {
    $bal = Shares $who
    $val = Value-Of $bal
    Need ($val -gt $usdcUnits) "balance worth $(Usd $val) USDC, need $(Usd $usdcUnits)"
    return [decimal]::Ceiling($bal * $usdcUnits / $val) + 1
}

# An oracle timestamp newer than $after (set_nav needs as_of > last and <= now).
function Fresh-AsOf($after) {
    for ($i = 0; $i -lt 20; $i++) {
        $now = Num (Call $EfId "nav-updater" "now")
        if ($now -gt $after) { return $now }
        Start-Sleep -Seconds 3
    }
    throw "oracle clock did not move past $after"
}

function Post-Nav($nav) {
    $cur = Json (Call $EfId "nav-updater" "nav")
    $t = Fresh-AsOf (Num $cur.as_of)
    Call $EfId "nav-updater" "set_nav" @("--nav", "$nav", "--as_of", "$t") | Out-Null
}

function Sync-Nav { return (Call $VaultId "nav-updater" "sync_nav" -Send).Trim('"') }

function Advance-30 {
    Call $EfId "deployer" "demo_advance" @("--days", "30", "--apr_bps", "350") | Out-Null
    $r = Sync-Nav
    Need ($r -ceq "Accepted") "sync_nav after demo_advance answered $r"
}

$Results = New-Object System.Collections.ArrayList

function Step($id, $title, [scriptblock]$body) {
    Write-Host ""
    Write-Host "== $id) $title" -ForegroundColor Cyan
    try {
        $detail = & $body
        [void]$Results.Add([pscustomobject]@{ Step = $id; Title = $title; Result = "PASS"; Detail = "$detail" })
        Write-Host "   PASS  $detail" -ForegroundColor Green
    } catch {
        $msg = $_.Exception.Message
        [void]$Results.Add([pscustomobject]@{ Step = $id; Title = $title; Result = "FAIL"; Detail = $msg })
        Write-Host "   FAIL  $msg" -ForegroundColor Red
    }
}

# ------------------------------------------------------------------ setup

$EnvMap  = Read-EnvFile $EnvFile
$UsdcId  = Require-ContractId $EnvMap "NEXT_PUBLIC_USDC_ID"
$UstryId = Require-ContractId $EnvMap "NEXT_PUBLIC_USTRY_ID"
$EfId    = Require-ContractId $EnvMap "NEXT_PUBLIC_ETHERFUSE_ID"
$VaultId = Require-ContractId $EnvMap "NEXT_PUBLIC_VAULT_ID"
try { $UsdcAsset = "USDC:" + (Addr "usdc-issuer") } catch { Fail-Setup $_.Exception.Message }
Write-Host "vault $VaultId"
Write-Host "oracle $EfId"

# ------------------------------------------------------------------ steps

Step "a" "refresh NAV (fresh, Normal mode, not paused)" {
    # Leftovers from an interrupted run: unpause, restore an attack NAV.
    if ((Call $VaultId "deployer" "paused") -ceq "true") { Call $VaultId "guardian" "unpause" | Out-Null }
    $n = Nav-Info
    if ("$($n.oracle_nav)" -cne "$($n.nav)") { Post-Nav $n.nav }

    $refresh = Join-Path $PSScriptRoot "refresh-nav.ps1"
    & powershell -ExecutionPolicy Bypass -File $refresh *> $null
    Need ($LASTEXITCODE -eq 0) "refresh-nav.ps1 exited with $LASTEXITCODE"
    $n = Nav-Info
    $mode = if ($n.mode -is [string]) { $n.mode } else { "$($n.mode)" }
    Need ($n.fresh -eq $true) "NAV is not fresh after refresh-nav"
    Need ($mode -cmatch 'Normal') "vault mode is $mode"
    "NAV $(Usd $n.nav), fresh, mode Normal"
}

Step "b" "new e2e-user: fund, USDC trustline, mint 500 USDC" {
    Invoke-StellarCli @("keys", "generate", "e2e-user", "--overwrite") | Out-Null
    Invoke-StellarCli @("keys", "fund", "e2e-user", "--network", $Net) | Out-Null
    Invoke-StellarCli @("tx", "new", "change-trust", "--source", "e2e-user", "--line", $UsdcAsset, "--network", $Net) | Out-Null
    $user = Addr "e2e-user"
    Call $UsdcId "usdc-issuer" "mint" @("--to", $user, "--amount", "$(500 * $U)") | Out-Null
    $bal = Usdc-Balance "e2e-user"
    Need ($bal -eq 500 * $U) "USDC balance is $(Usd $bal), expected 500"
    "$user holds $(Usd $bal) USDC"
}

Step "c" "sponsor funds a 1,000 USDC, 30-day campaign" {
    Invoke-StellarCli @("keys", "address", "sponsor") | Out-Null
    Invoke-StellarCli @("tx", "new", "change-trust", "--source", "sponsor", "--line", $UsdcAsset, "--network", $Net) | Out-Null
    $sponsor = Addr "sponsor"
    if ((Usdc-Balance "sponsor") -lt 1000 * $U) {
        Call $UsdcId "usdc-issuer" "mint" @("--to", $sponsor, "--amount", "$(1000 * $U)") | Out-Null
    }
    $info = Json (Call $VaultId "deployer" "reward_info")
    $now = Num (Call $VaultId "deployer" "now")
    $note = ""
    if (-not $info.closed -and $info.sponsor) {
        if ($now -lt (Num $info.end)) {
            # Left running by an earlier run: move the demo clock to its end.
            $days = [int][math]::Ceiling(((Num $info.end) - $now) / $Day)
            Call $EfId "deployer" "demo_advance" @("--days", "$days", "--apr_bps", "350") | Out-Null
            $r = Sync-Nav
            Need ($r -ceq "Accepted") "sync_nav after demo_advance answered $r"
            $note = " (advanced $days days to end the running campaign"
        } else {
            $note = " (previous campaign had ended"
        }
        Call $VaultId "sponsor" "close_epoch" | Out-Null
        $note += ", closed it first)"
    }
    $id = Call $VaultId "sponsor" "fund_epoch" @("--sponsor", $sponsor, "--usdc_amount", "$(1000 * $U)", "--duration_secs", "$(30 * $Day)")
    $info = Json (Call $VaultId "deployer" "reward_info")
    Need ($info.active -eq $true) "reward_info.active is false after fund_epoch"
    Need ((Num $info.budget) -gt 0) "campaign budget is 0"
    "epoch $id, budget $(Spusd (Num $info.budget)) spUSD$note"
}

Step "d" "e2e-user deposits 200 USDC" {
    $user = Addr "e2e-user"
    $before = Shares "e2e-user"
    Call $VaultId "e2e-user" "deposit" @("--user", $user, "--usdc_amount", "$(200 * $U)", "--min_shares", "0") | Out-Null
    $got = (Shares "e2e-user") - $before
    $val = Value-Of $got
    Need ($val -le 200 * $U -and $val -ge [decimal]199.9 * $U) "shares worth $(Usd $val) USDC, expected ~200"
    Need ($got -ge 190 * $S -and $got -le [decimal]200.5 * $S) "got $(Spusd $got) spUSD, expected ~200"
    "got $(Spusd $got) spUSD worth $(Usd $val) USDC"
}

Step "e" "+30 days: NAV and the user's value go up" {
    $nav0 = Num (Nav-Info).nav
    $val0 = Value-Of (Shares "e2e-user")
    Advance-30
    $nav1 = Num (Nav-Info).nav
    $val1 = Value-Of (Shares "e2e-user")
    Need ($nav1 -gt $nav0) "NAV did not increase ($(Usd $nav0) -> $(Usd $nav1))"
    Need ($val1 -gt $val0) "value did not increase ($(Usd $val0) -> $(Usd $val1))"
    "NAV $(Usd $nav0) -> $(Usd $nav1); value $(Usd $val0) -> $(Usd $val1)"
}

Step "f" "claim_rewards moves rewards into vesting" {
    $user = Addr "e2e-user"
    $added = Num (Call $VaultId "e2e-user" "claim_rewards" @("--user", $user))
    $r = Json (Call $VaultId "deployer" "user_rewards" @("--user", $user))
    Need ((Num $r.vesting) -gt 0) "vesting is 0 after claim_rewards"
    "added $(Spusd $added) spUSD; vesting $(Spusd (Num $r.vesting)) spUSD"
}

Step "g" "+30 days, release vested rewards" {
    $user = Addr "e2e-user"
    Advance-30
    $before = Shares "e2e-user"
    $released = Num (Call $VaultId "e2e-user" "release" @("--user", $user))
    $after = Shares "e2e-user"
    Need ($released -gt 0) "release returned 0"
    Need ($after -gt $before) "spUSD did not increase ($(Spusd $before) -> $(Spusd $after))"
    "released $(Spusd $released) spUSD (about $(Usd (Value-Of $released)) USDC)"
}

Step "h" "instant withdraw 10 USDC pays 9.99 USDC" {
    $user = Addr "e2e-user"
    $shares = Shares-For "e2e-user" (10 * $U)
    $before = Usdc-Balance "e2e-user"
    Call $VaultId "e2e-user" "withdraw_instant" @("--user", $user, "--shares", "$shares", "--min_out", "0") | Out-Null
    $got = (Usdc-Balance "e2e-user") - $before
    Need ([math]::Abs($got - [decimal]9.99 * $U) -le 1000) "received $(Usd $got) USDC, expected 9.99"
    "received $(Usd $got) USDC (10 bps fee)"
}

Step "i" "queue 30 USDC: request, process, claim" {
    $user = Addr "e2e-user"
    $shares = Shares-For "e2e-user" (30 * $U)
    $id = Num (Call $VaultId "e2e-user" "request_withdraw" @("--user", $user, "--shares", "$shares"))
    $n = Num (Call $VaultId "e2e-user" "process_queue" @("--max_items", "10"))
    $req = Json (Call $VaultId "deployer" "withdraw_request" @("--id", "$id"))
    Need ("$($req.status)" -cmatch 'Settled') "request $id is $($req.status) after process_queue"
    $before = Usdc-Balance "e2e-user"
    $paid = Num (Call $VaultId "e2e-user" "claim" @("--id", "$id"))
    $got = (Usdc-Balance "e2e-user") - $before
    Need ($got -eq $paid -and $got -ge [decimal]29.99 * $U) "received $(Usd $got) USDC (payout $(Usd $paid)), expected ~30"
    "request #$id, $n settled, claimed $(Usd $got) USDC"
}

Step "j" "outside-buyer buys USTRY for 20 USDC" {
    $buyer = Addr "outside-buyer"
    if ((Usdc-Balance "outside-buyer") -lt 20 * $U) {
        Call $UsdcId "usdc-issuer" "mint" @("--to", $buyer, "--amount", "$(1000 * $U)") | Out-Null
    }
    $s0 = Json (Call $VaultId "deployer" "usage_stats")
    $t0 = Num (Call $UstryId "outside-buyer" "balance" @("--id", $buyer))
    $out = Num (Call $VaultId "outside-buyer" "buy_ustry" @("--buyer", $buyer, "--usdc_amount", "$(20 * $U)", "--min_ustry_out", "0"))
    $s1 = Json (Call $VaultId "deployer" "usage_stats")
    $t1 = Num (Call $UstryId "outside-buyer" "balance" @("--id", $buyer))
    Need ((Num $s1.buys) -eq (Num $s0.buys) + 1) "buys $($s0.buys) -> $($s1.buys)"
    Need ((Num $s1.usdc_volume) -eq (Num $s0.usdc_volume) + 20 * $U) "usdc_volume did not grow by 20"
    Need ((Num $s1.ustry_volume) -eq (Num $s0.ustry_volume) + $out) "ustry_volume did not grow by $out"
    Need ($t1 - $t0 -eq $out) "buyer USTRY grew by $(Usd ($t1 - $t0)), expected $(Usd $out)"
    "bought $(Usd $out) USTRY; buys $($s0.buys) -> $($s1.buys), USDC volume $(Usd (Num $s0.usdc_volume)) -> $(Usd (Num $s1.usdc_volume))"
}

Step "k" "NAV attack 1.31 is rejected, then the NAV is restored" {
    $nav0 = Num (Nav-Info).nav
    Post-Nav 13100000
    $r = Sync-Nav
    $nav1 = Num (Nav-Info).nav
    Need ($r -ceq "Rejected") "sync_nav answered $r to NAV 1.31"
    Need ($nav1 -eq $nav0) "vault NAV changed $(Usd $nav0) -> $(Usd $nav1)"
    Post-Nav $nav0
    $r2 = Sync-Nav
    $n = Nav-Info
    Need ($r2 -ceq "Accepted") "sync_nav answered $r2 to the restored NAV"
    Need ((Num $n.nav) -eq $nav0 -and (Num $n.oracle_nav) -eq $nav0) "NAV not restored to $(Usd $nav0)"
    "1.31 -> Rejected (vault kept $(Usd $nav0)); restored -> Accepted"
}

Step "l" "guardian pause blocks deposits but not the queue" {
    $user = Addr "e2e-user"
    Call $VaultId "guardian" "pause" | Out-Null
    try {
        $dep = Call $VaultId "e2e-user" "deposit" @("--user", $user, "--usdc_amount", "$(1 * $U)", "--min_shares", "0") -MayFail
        Need ($null -eq $dep) "deposit succeeded while paused"
        Need ($script:LastErr -cmatch '#16') "deposit failed, but not with Paused (#16)"
        $shares = Shares-For "e2e-user" (5 * $U)
        $id = Num (Call $VaultId "e2e-user" "request_withdraw" @("--user", $user, "--shares", "$shares"))
    } finally {
        Call $VaultId "guardian" "unpause" | Out-Null
    }
    Need ((Call $VaultId "deployer" "paused") -ceq "false") "vault still paused after unpause"
    # Clean up: settle and claim the request made while paused.
    Call $VaultId "e2e-user" "process_queue" @("--max_items", "10") | Out-Null
    $paid = Num (Call $VaultId "e2e-user" "claim" @("--id", "$id"))
    "deposit -> Paused (#16); request #$id accepted while paused; unpaused; claimed $(Usd $paid) USDC"
}

# ------------------------------------------------------------------ summary

$passed = @($Results | Where-Object { $_.Result -ceq "PASS" }).Count
Write-Host ""
Write-Host "================ E2E SUMMARY ================" -ForegroundColor Cyan
foreach ($r in $Results) {
    $color = if ($r.Result -ceq "PASS") { "Green" } else { "Red" }
    Write-Host ("{0,-2} {1,-5} {2}" -f $r.Step, $r.Result, $r.Title) -ForegroundColor $color
    Write-Host ("         {0}" -f $r.Detail)
}
Write-Host ""
Write-Host "$passed / $($Results.Count) steps passed" -ForegroundColor $(if ($passed -eq $Results.Count) { "Green" } else { "Red" })
if ($passed -ne $Results.Count) { exit 1 }
exit 0
