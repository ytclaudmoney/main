#!/usr/bin/env bash
# Holt das KI-Signal (Papier-Experiment) aus dem oeffentlichen GitHub-Zweig "ki-signale"
# und legt es fuer den KI-Bot ab. Laeuft per cron alle 5 Minuten:
#   */5 * * * * root /opt/tradingbot/scripts/ki-sync.sh >> /var/log/ki-sync.log 2>&1
# Braucht keinen Schluessel: das Repo ist oeffentlich, es wird nur gelesen.
set -euo pipefail
URL="https://raw.githubusercontent.com/ytclaudmoney/main/ki-signale/ki/signal.json"
DIR=/opt/tradingbot/user_data/ki
mkdir -p "$DIR"
TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
curl -fsS -m 30 -H 'Cache-Control: no-cache' "$URL?t=$(date +%s)" -o "$TMP"

# Pruefen, bevor der Bot es sieht: gueltiges JSON, bekannte Werte, Grenzen eingehalten.
python3 - "$TMP" <<'PY'
import json, sys
from datetime import datetime, timedelta, timezone
d = json.load(open(sys.argv[1], encoding="utf-8"))
assert d.get("version") == 1, "version"
ts = datetime.fromisoformat(d["erstellt"].replace("Z", "+00:00"))
assert ts.tzinfo is not None, "Zeitzone fehlt"
assert ts <= datetime.now(timezone.utc) + timedelta(minutes=5), "Zeit in der Zukunft"
pos = d["positionen"]
assert set(pos) <= {"BTC", "ETH"}, "nur BTC/ETH"
for c, p in pos.items():
    assert p["richtung"] in ("long", "short", "flat"), c
    if p["richtung"] != "flat":
        assert 0.05 <= float(p["anteil"]) <= 0.5, c + " anteil"
        assert 2 <= float(p["stopp_prozent"]) <= 25, c + " stopp"
PY

if ! cmp -s "$TMP" "$DIR/signal.json"; then
  install -o 1000 -g 1000 -m 644 "$TMP" "$DIR/signal.json"
  echo "$(date -Is) neues Signal: $(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["erstellt"])' "$DIR/signal.json")"
fi
