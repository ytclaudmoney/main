# Backtest aller Strategien: Training 2023-2024, Pruefung 2025-heute.
# Aufruf im Ordner "bot":  powershell -ExecutionPolicy Bypass -File scripts\backtest-all.ps1
# Standard-Gebuehr 0.15 % pro Order (0.1 % Binance + ~0.05 % Puffer fuer Slippage).
# Scalping zusaetzlich mit 0 % und 0.075 % Gebuehr, um Strategie-Vorteil und Kosten zu trennen.
$ErrorActionPreference = "Continue"
$ranges = [ordered]@{ "1_training_2023-2024" = "20230101-20250101"; "2_pruefung_2025-heute" = "20250101-" }
$runs = @(
  @{ s = "TrendFollowV1";    fee = "0.0015" },
  @{ s = "TrendFollowV2";    fee = "0.0015" },
  @{ s = "RegimeTrend4h";    fee = "0.0015" },
  @{ s = "DonchianBreakout"; fee = "0.0015" },
  @{ s = "ScalpMeanRev5m";   fee = "0.0015" },
  @{ s = "ScalpMeanRev5m";   fee = "0.00075" },
  @{ s = "ScalpMeanRev5m";   fee = "0" }
)
$out = "user_data\backtest_reports"
New-Item -ItemType Directory -Force -Path $out | Out-Null
$failed = @()

Write-Host "== Kursdaten laden (5m, 1h, 4h, 1d ab 2022) =="
docker compose run --rm freqtrade download-data --config /freqtrade/user_data/config.json `
  --timeframes 5m 1h 4h 1d --timerange 20220101- --pairs BTC/USDT ETH/USDT SOL/USDT BNB/USDT XRP/USDT ADA/USDT
if ($LASTEXITCODE -ne 0) { Write-Host "FEHLER: Kursdaten konnten nicht geladen werden (Exit $LASTEXITCODE)."; exit 1 }

foreach ($run in $runs) {
  foreach ($r in $ranges.GetEnumerator()) {
    $file = "$out\$($run.s)_fee$($run.fee)_$($r.Key).txt"
    Write-Host "== $($run.s)  Gebuehr $($run.fee)  $($r.Key) =="
    docker compose run --rm freqtrade backtesting --config /freqtrade/user_data/config.json `
      --strategy $run.s --timerange $r.Value --fee $run.fee --breakdown month 2>&1 | Out-File -Encoding utf8 $file
    if ($LASTEXITCODE -ne 0) { $failed += "$($run.s) fee $($run.fee) $($r.Key)"; Write-Host "FEHLER (Exit $LASTEXITCODE), siehe $file"; continue }
    Select-String -Path $file -Pattern "Total profit %|Max % of account underwater|Absolute drawdown|Total/Daily Avg Trades|Market change|Profit factor|Sharpe|Win  Draw  Loss" | ForEach-Object { $_.Line }
  }
}
if ($failed.Count -gt 0) {
  Write-Host "FEHLGESCHLAGEN ($($failed.Count)):"; $failed | ForEach-Object { Write-Host "  $_" }; exit 1
}
Write-Host "Fertig, alle Backtests erfolgreich. Vollstaendige Berichte in $out"
