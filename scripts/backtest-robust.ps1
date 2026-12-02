# Robustheitstest: Trendlinie mit 50/75/100/150/200 Tagen statt nur 100,
# plus frueher Zeitraum 2018-2022 (Crash 2018, Boom 2021, Crash 2022), den keine Strategie je gesehen hat.
# Aufruf im Ordner "bot":  powershell -ExecutionPolicy Bypass -File scripts\backtest-robust.ps1
$ErrorActionPreference = "Continue"
$ranges = [ordered]@{ "0_frueh_2018-2022" = "20180101-20230101"; "1_training_2023-2024" = "20230101-20250101"; "2_pruefung_2025-heute" = "20250101-"; "3_gesamt_2023-heute" = "20230101-" }
$out = "user_data\backtest_reports"
New-Item -ItemType Directory -Force -Path $out | Out-Null
$failed = @()

# Lange Historie laden (Spot ab 2017, Futures so weit vorhanden)
docker compose run --rm freqtrade download-data --config /freqtrade/user_data/config.json `
  --timeframes 1d --timerange 20170801- --pairs BTC/USDT ETH/USDT
docker compose run --rm freqtrade download-data --config /freqtrade/user_data/config.json `
  --config /freqtrade/user_data/config.futures.btceth.json --timeframes 1d --timerange 20190901-
$runs = @(
  @{ s = "DailySMA100";   cfg = "/freqtrade/user_data/config.btceth.json" },
  @{ s = "DailySMA100LS"; cfg = "/freqtrade/user_data/config.futures.btceth.json" }
)
foreach ($run in $runs) {
  foreach ($n in @("50", "75", "100", "150", "200")) {
    foreach ($r in $ranges.GetEnumerator()) {
      $file = "$out\robust_$($run.s)_sma$($n)_$($r.Key).txt"
      Write-Host "== $($run.s)  SMA $n  $($r.Key) =="
      docker compose run --rm -e FREQTRADE__BOT_SMA_PERIOD=$n freqtrade backtesting --config /freqtrade/user_data/config.json `
        --config $run.cfg --strategy $run.s --timerange $r.Value --fee 0.0015 2>&1 | Out-File -Encoding utf8 $file
      if ($LASTEXITCODE -ne 0) { $failed += "$($run.s) $n $($r.Key)"; Write-Host "FEHLER, siehe $file"; continue }
      Select-String -Path $file -Pattern "Total profit %|Max % of account underwater|Total/Daily Avg Trades|Backtesting from" | ForEach-Object { $_.Line }
    }
  }
}
if ($failed.Count -gt 0) { Write-Host "FEHLGESCHLAGEN:"; $failed | ForEach-Object { Write-Host "  $_" }; exit 1 }
Write-Host "Fertig. Berichte in $out"
