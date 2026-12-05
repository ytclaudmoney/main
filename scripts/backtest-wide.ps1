# DailySMA100 auf erweitertem Coin-Universum inkl. Meme-Coins.
# Aufruf im Ordner "bot":  powershell -ExecutionPolicy Bypass -File scripts\backtest-wide.ps1
$ErrorActionPreference = "Continue"
$majors = "BTC/USDT ETH/USDT"
$alts   = "SOL/USDT BNB/USDT XRP/USDT ADA/USDT AVAX/USDT LINK/USDT"
$memes  = "DOGE/USDT SHIB/USDT PEPE/USDT WIF/USDT BONK/USDT FLOKI/USDT"
$groups = [ordered]@{ "a_majors" = $majors; "b_majors_alts" = "$majors $alts"; "c_memes" = $memes; "d_alle" = "$majors $alts $memes" }
$ranges = [ordered]@{ "1_training_2023-2024" = "20230101-20250101"; "2_pruefung_2025-heute" = "20250101-" }
$out = "user_data\backtest_reports"
New-Item -ItemType Directory -Force -Path $out | Out-Null
$failed = @()

docker compose run --rm freqtrade download-data --config /freqtrade/user_data/config.json `
  --config /freqtrade/user_data/config.wide.json --timeframes 1d --timerange 20220101-
if ($LASTEXITCODE -ne 0) { Write-Host "WARNUNG: Download meldet Fehler (evtl. einzelne Paare nicht verfuegbar)." }

foreach ($g in $groups.GetEnumerator()) {
  $pairs = $g.Value -split " "
  foreach ($r in $ranges.GetEnumerator()) {
    $file = "$out\DailySMA100_$($g.Key)_$($r.Key).txt"
    Write-Host "== $($g.Key)  $($r.Key) =="
    docker compose run --rm freqtrade backtesting --config /freqtrade/user_data/config.json `
      --config /freqtrade/user_data/config.wide.json --strategy DailySMA100 --timerange $r.Value `
      --fee 0.0015 --pairs @pairs 2>&1 | Out-File -Encoding utf8 $file
    if ($LASTEXITCODE -ne 0) { $failed += "$($g.Key) $($r.Key)"; Write-Host "FEHLER, siehe $file"; continue }
    Select-String -Path $file -Pattern "Total profit %|Max % of account underwater|Total/Daily Avg Trades|Market change|Profit factor|Sharpe" | ForEach-Object { $_.Line }
  }
}
if ($failed.Count -gt 0) { Write-Host "FEHLGESCHLAGEN:"; $failed | ForEach-Object { Write-Host "  $_" }; exit 1 }
Write-Host "Fertig. Berichte in $out"
