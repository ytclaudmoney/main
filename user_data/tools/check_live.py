"""Nur-Lese-Pruefung des Binance-Futures-Kontos vor dem Live-Start. Handelt NICHT.
Aufruf:  docker compose --profile live run --rm --entrypoint python freqtrade-live /freqtrade/user_data/tools/check_live.py
"""
import os
import sys

import json

import ccxt

key = os.environ.get("FREQTRADE__EXCHANGE__KEY", "")
secret = os.environ.get("FREQTRADE__EXCHANGE__SECRET", "")
if not key or not secret:
    print("FEHLER: Kein API-Schluessel in .env.live gefunden.")
    sys.exit(1)

try:
    need = float(json.load(open("/freqtrade/user_data/config.live.json"))["available_capital"])
except Exception:  # noqa: BLE001
    need = 200.0

ex = ccxt.binanceusdm({"apiKey": key, "secret": secret, "enableRateLimit": True})
ok = True
try:
    bal = ex.fetch_balance()
    usdt = bal.get("USDT", {})
    print(f"Futures-Wallet USDT: gesamt {usdt.get('total')}, frei {usdt.get('free')}")
    # "total" enthaelt auch die Margin offener Positionen (wichtig beim Umzug mit offenen Trades)
    if (usdt.get("total") or 0) < need:
        print(f"FEHLT: weniger als {need:.0f} USDT im USDS-M-Futures-Wallet. Bitte USDT dorthin uebertragen.")
        ok = False
except Exception as e:  # noqa: BLE001
    print(f"FEHLER beim Kontostand: {type(e).__name__}: {e}")
    sys.exit(1)

try:
    dual = ex.fapiPrivateGetPositionSideDual().get("dualSidePosition")
    print(f"Positionsmodus Hedge (muss False sein): {dual}")
    ok &= str(dual).lower() == "false"
except Exception as e:  # noqa: BLE001
    print(f"Positionsmodus nicht lesbar: {e}"); ok = False
try:
    multi = ex.fapiPrivateGetMultiAssetsMargin().get("multiAssetsMargin")
    print(f"Multi-Assets-Modus (muss False sein): {multi}")
    ok &= str(multi).lower() == "false"
except Exception as e:  # noqa: BLE001
    print(f"Multi-Assets-Modus nicht lesbar: {e}"); ok = False
try:
    pos = [p for p in ex.fetch_positions(["BTC/USDT:USDT", "ETH/USDT:USDT"]) if float(p.get("contracts") or 0) != 0]
    print(f"Offene Positionen BTC/ETH: {len(pos)}")
except Exception as e:  # noqa: BLE001
    print(f"Positionen nicht lesbar: {e}")

print("ERGEBNIS: OK, bereit fuer den Start." if ok else "ERGEBNIS: Einstellungen anpassen (siehe oben).")
sys.exit(0 if ok else 2)
