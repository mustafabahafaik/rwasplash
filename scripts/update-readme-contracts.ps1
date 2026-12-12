# Rewrites the "Deployed contracts" block of README.md (between
# <!-- CONTRACTS:START --> and <!-- CONTRACTS:END -->) from
# deployments\testnet.json. fresh-deploy.ps1 calls it after a deploy; it can
# also be run on its own:
#   powershell -ExecutionPolicy Bypass -File scripts\update-readme-contracts.ps1
# Public contract ids only. ASCII-only file: non-ASCII characters are built
# from code points.

$Root = Split-Path -Parent $PSScriptRoot
$JsonFile = Join-Path $Root "deployments\testnet.json"
$Readme = Join-Path $Root "README.md"
$StartMark = "<!-- CONTRACTS:START -->"
$EndMark = "<!-- CONTRACTS:END -->"
$Ellipsis = [string][char]0x2026
$Explorer = "https://stellar.expert/explorer/testnet/contract/"

if (-not (Test-Path $JsonFile)) { Write-Host "ERROR: $JsonFile not found" -ForegroundColor Red; exit 1 }
if (-not (Test-Path $Readme)) { Write-Host "ERROR: $Readme not found" -ForegroundColor Red; exit 1 }

$D = Get-Content -Raw -Path $JsonFile | ConvertFrom-Json
$Date = $D.date
if ($Date -is [datetime]) { $Date = $Date.ToUniversalTime().ToString("yyyy-MM-dd", [Globalization.CultureInfo]::InvariantCulture) }
else { $Date = ([string]$Date).Substring(0, 10) }

foreach ($k in @("vault", "mock_etherfuse", "usdc_sac", "ustry_sac")) {
    $v = [string]$D.$k
    if (-not ($v -cmatch '^C[A-Z2-7]{55}$')) { Write-Host "ERROR: $k is not a contract id: '$v'" -ForegroundColor Red; exit 1 }
}

function Format-Row($label, $id) {
    $short = $id.Substring(0, 6) + $Ellipsis + $id.Substring($id.Length - 6)
    return "| $label | ``$short`` | [stellar.expert]($Explorer$id) |"
}

$Lines = @(
    $StartMark,
    "Stellar testnet, deployed $Date (ids from [``deployments/testnet.json``](deployments/testnet.json)).",
    "",
    "| Contract | ID | Explorer |",
    "|---|---|---|",
    (Format-Row "RWASplash Vault" $D.vault),
    (Format-Row "spUSD share token (the vault itself)" $D.vault),
    (Format-Row "MockEtherfuse" $D.mock_etherfuse),
    (Format-Row "USDC (SAC, test asset)" $D.usdc_sac),
    (Format-Row "USTRY (SAC, test asset)" $D.ustry_sac),
    $EndMark
)

$Utf8 = New-Object System.Text.UTF8Encoding($false)
$Text = [IO.File]::ReadAllText($Readme, $Utf8)
$Nl = "`n"
if ($Text.Contains("`r`n")) { $Nl = "`r`n" }

$S = $Text.IndexOf($StartMark, [StringComparison]::Ordinal)
$E = $Text.IndexOf($EndMark, [StringComparison]::Ordinal)
if ($S -lt 0 -or $E -lt $S) { Write-Host "ERROR: README.md has no CONTRACTS:START / CONTRACTS:END block" -ForegroundColor Red; exit 1 }

$New = $Text.Substring(0, $S) + ($Lines -join $Nl) + $Text.Substring($E + $EndMark.Length)
if ($New -ceq $Text) {
    Write-Host "-> README.md contracts block already up to date"
} else {
    [IO.File]::WriteAllText($Readme, $New, $Utf8)
    Write-Host "-> README.md contracts block rewritten from deployments\testnet.json"
}
exit 0
