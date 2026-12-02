# Tages-Trendfolge nur BTC/ETH: Training 2023-2024, Pruefung 2025-heute, Gesamt.
# Aufruf im Ordner "bot":  powershell -ExecutionPolicy Bypass -File scripts\backtest-daily.ps1
$ErrorActionPreference = "Continue"
$ranges = [ordered]@{ "1_training_2023-2024" = "20230101-20250101"; "2_pruefung_2025-heute" = "20250101-"; "3_gesamt_2023-heute" = "20230101-" }
$strategies = @("DailySMA100", "DailyDonchian20")
$out = "user_data\backtest_reports"
New-Item -ItemType Directory -Force -Path $out | Out-Null
$failed = @()

docker compose run --rm freqtrade download-data --config /freqtrade/user_data/config.json `
  --timeframes 1d --timerange 20220101- --pairs BTC/USDT ETH/USDT
if ($LASTEXITCODE -ne 0) { Write-Host "FEHLER: Kursdaten konnten nicht geladen werden."; exit 1 }

foreach ($s in $strategies) {
  foreach ($r in $ranges.GetEnumerator()) {
    $file = "$out\$($s)_btceth_$($r.Key).txt"
    Write-Host "== $s  $($r.Key) =="
    docker compose run --rm freqtrade backtesting --config /freqtrade/user_data/config.json `
      --config /freqtrade/user_data/config.btceth.json --strategy $s --timerange $r.Value `
      --fee 0.0015 --breakdown month 2>&1 | Out-File -Encoding utf8 $file
    if ($LASTEXITCODE -ne 0) { $failed += "$s $($r.Key)"; Write-Host "FEHLER, siehe $file"; continue }
    Select-String -Path $file -Pattern "Total profit %|Max % of account underwater|Total/Daily Avg Trades|Market change|Profit factor|Sharpe|Backtesting from" | ForEach-Object { $_.Line }
  }
}
if ($failed.Count -gt 0) { Write-Host "FEHLGESCHLAGEN:"; $failed | ForEach-Object { Write-Host "  $_" }; exit 1 }
Write-Host "Fertig. Berichte in $out"
