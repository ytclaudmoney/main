# DailySMA100LS (Long+Short, Futures) vs. DailySMA100 (nur Long, Spot), BTC/ETH.
# Aufruf im Ordner "bot":  powershell -ExecutionPolicy Bypass -File scripts\backtest-longshort.ps1
$ErrorActionPreference = "Continue"
$ranges = [ordered]@{ "1_training_2023-2024" = "20230101-20250101"; "2_pruefung_2025-heute" = "20250101-"; "3_gesamt_2023-heute" = "20230101-" }
$out = "user_data\backtest_reports"
New-Item -ItemType Directory -Force -Path $out | Out-Null
$failed = @()

# Futures-Kerzen inkl. Funding-Raten
docker compose run --rm freqtrade download-data --config /freqtrade/user_data/config.json `
  --config /freqtrade/user_data/config.futures.btceth.json --timeframes 1d --timerange 20220101-
if ($LASTEXITCODE -ne 0) { Write-Host "FEHLER: Futures-Daten konnten nicht geladen werden."; exit 1 }

foreach ($lev in @("1", "2")) {
  foreach ($r in $ranges.GetEnumerator()) {
    $file = "$out\DailySMA100LS_lev$($lev)_$($r.Key).txt"
    Write-Host "== Long+Short Hebel $lev  $($r.Key) =="
    docker compose run --rm -e FREQTRADE__BOT_LEVERAGE=$lev freqtrade backtesting --config /freqtrade/user_data/config.json `
      --config /freqtrade/user_data/config.futures.btceth.json --strategy DailySMA100LS --timerange $r.Value `
      --fee 0.0015 --breakdown month 2>&1 | Out-File -Encoding utf8 $file
    if ($LASTEXITCODE -ne 0) { $failed += "lev$lev $($r.Key)"; Write-Host "FEHLER, siehe $file"; continue }
    Select-String -Path $file -Pattern "Total profit %|Max % of account underwater|Total/Daily Avg Trades|Long / Short|Market change|Profit factor|Sharpe" | ForEach-Object { $_.Line }
  }
}
if ($failed.Count -gt 0) { Write-Host "FEHLGESCHLAGEN:"; $failed | ForEach-Object { Write-Host "  $_" }; exit 1 }
Write-Host "Fertig. Berichte in $out"
