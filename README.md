# Trading-Bot

Autonomer Krypto-Trading-Bot auf Basis von [Freqtrade](https://www.freqtrade.io/) (Open Source, Python).

**Status:** Schritt 1 (Fundament). Läuft ausschließlich im **Dry-Run** mit 1000 USDT Spielgeld.
Die Startstrategie `TrendFollowV1` ist **nicht validiert**, sie wird in Schritt 2 getestet und ersetzt.

## Fahrplan

1. **Fundament** – Freqtrade lokal auf dem Windows-PC, Dry-Run. ← *jetzt*
2. **Strategie** – Backtests über ≥ 2 Jahre inkl. Gebühren/Slippage, Out-of-Sample-Prüfung, Vergleich mit BTC halten, Hebel 1x/2x/3x im Vergleich.
3. **Dashboard** – eigenes futuristisches Web-Dashboard (Balance, P/L, Equity-Kurve, Trades, Live-Log, Not-Aus).
4. **Papier-Trading ≥ 4 Wochen**, danach Entscheidung über echtes Geld (kleiner Betrag, API-Schlüssel ohne Auszahlungsrecht).

## Installation (Windows)

1. **Docker Desktop** installieren: https://www.docker.com/products/docker-desktop/
   Bei der Installation „Use WSL 2“ angehakt lassen, danach PC neu starten und Docker Desktop einmal öffnen.
2. **Git** installieren (falls nicht vorhanden): https://git-scm.com/download/win
3. PowerShell öffnen und das Projekt holen:
   ```powershell
   cd "D:\Claude"
   git clone https://github.com/ytclaudmoney/main.git "Trading Bot\bot"
   cd "Trading Bot\bot"
   copy .env.example .env
   notepad .env
   ```
   In `.env` Passwort und die beiden Zufallsschlüssel durch eigene lange Werte ersetzen, speichern.
4. Bot starten:
   ```powershell
   docker compose up -d
   docker compose logs -f
   ```
   (`Strg+C` beendet nur die Log-Anzeige, der Bot läuft weiter.)
5. **Dashboard** im Browser: http://127.0.0.1:8090 (Login mit Benutzer/Passwort aus `.env`).
   Das Standard-Interface von Freqtrade (FreqUI) gibt es zusätzlich unter http://127.0.0.1:8080.
   Vorschau mit Testdaten ohne laufenden Bot: http://127.0.0.1:8090/?demo=1
6. Bot stoppen: `docker compose down`

Der Bot handelt nur, solange der PC an ist und Docker Desktop läuft.
Energiesparmodus/Ruhezustand in Windows deshalb deaktivieren.

## Hebel (optional, nicht empfohlen vor Validierung)

`user_data/config.futures.json` schaltet auf Futures (isolated margin) um. Der Hebel steht in `bot_leverage` (Standard 1).
Start mit Futures: in `docker-compose.yml` zusätzlich `--config /freqtrade/user_data/config.futures.json` anhängen.
Hebel vervielfacht Gewinne **und** Verluste; bei 3x führt eine Gegenbewegung von ca. 33 % zur Liquidation.

## Sicherheit

- `.env` (Passwörter, später API-Schlüssel) wird nie ins Repo hochgeladen.
- Das Web-Interface ist nur auf dem eigenen PC erreichbar (127.0.0.1).
- Live-Betrieb später nur mit API-Schlüssel **ohne Auszahlungsrecht** und IP-Beschränkung.
