"""
KiSignal - Papier-Experiment: Claude liest Nachrichten + Kurse und entscheidet.

Die Strategie rechnet selbst NICHTS aus. Sie fuehrt nur aus, was in
user_data/ki/signal.json steht. Die Datei holt der Bot selbst alle 5 Minuten
aus dem oeffentlichen GitHub-Zweig "ki-signale" (nur lesen, kein Schluessel)
und uebernimmt sie nur, wenn sie gueltig ist.

Format von signal.json (Version 1):
{
  "version": 1,
  "erstellt": "2026-12-03T13:00:00Z",
  "positionen": {
    "BTC": {"richtung": "long", "anteil": 0.4, "stopp_prozent": 8},
    "ETH": {"richtung": "flat"}
  },
  "zusammenfassung": "Kurzbegruendung"
}
richtung: long | short | flat
anteil:   Anteil am ganzen Bot-Konto, 0.05 bis 0.5 je Coin
stopp_prozent: Abstand vom Einstieg, 2 bis 25

Regeln:
- Nur Dry-Run, Hebel 1x.
- Neue Positionen nur, wenn das Signal juenger als 30 Stunden ist.
- Je Signal und Coin hoechstens ein Einstieg (nach einem Stopp kein
  Wiedereinstieg, bis ein neues Signal kommt).
- Passt eine offene Position nicht mehr zum Signal (andere Richtung
  oder flat), wird sie geschlossen.
- Groessenaenderungen offener Positionen werden (noch) nicht umgesetzt.
"""
import json
import logging
import os
import time
from datetime import datetime, timedelta, timezone

from pandas import DataFrame

from freqtrade.persistence import Trade
from freqtrade.strategy import IStrategy, stoploss_from_open

logger = logging.getLogger(__name__)

SIGNAL_FILE = "/freqtrade/user_data/ki/signal.json"
SIGNAL_URL = "https://raw.githubusercontent.com/ytclaudmoney/main/ki-signale/ki/signal.json"
FETCH_EVERY = 300  # Sekunden


def valid_signal(d: dict) -> bool:
    try:
        if d.get("version") != 1:
            return False
        ts = datetime.fromisoformat(d["erstellt"].replace("Z", "+00:00"))
        # Zeitzone Pflicht, nicht in der Zukunft (5 Min. Toleranz)
        if ts.tzinfo is None or ts > datetime.now(timezone.utc) + timedelta(minutes=5):
            return False
        pos = d["positionen"]
        if not set(pos) <= {"BTC", "ETH"}:
            return False
        for p in pos.values():
            if p["richtung"] not in ("long", "short", "flat"):
                return False
            if p["richtung"] != "flat":
                if not (0.05 <= float(p["anteil"]) <= 0.5 and 2 <= float(p["stopp_prozent"]) <= 25):
                    return False
        return True
    except Exception:
        return False
MAX_AGE = timedelta(hours=30)


class KiSignal(IStrategy):
    INTERFACE_VERSION = 3
    timeframe = "5m"
    can_short = True
    minimal_roi = {"0": 100}
    stoploss = -0.25          # harte Untergrenze, falls das Signal keinen Stopp nennt
    use_custom_stoploss = True
    use_exit_signal = False   # Ausstiege laufen ueber custom_exit
    process_only_new_candles = True
    startup_candle_count = 1

    _cache = (None, None)  # (mtime, daten)
    _last_fetch = 0.0

    def bot_loop_start(self, current_time, **kwargs) -> None:
        if time.time() - self._last_fetch < FETCH_EVERY:
            return
        self._last_fetch = time.time()
        try:
            import requests
            r = requests.get(SIGNAL_URL, params={"t": int(time.time())}, timeout=20,
                             headers={"Cache-Control": "no-cache"})
            r.raise_for_status()
            d = r.json()
            if not valid_signal(d):
                logger.warning("KI-Signal ungueltig, ignoriert")
                return
            text = json.dumps(d, ensure_ascii=False, indent=2)
            try:
                with open(SIGNAL_FILE, encoding="utf-8") as f:
                    if f.read() == text:
                        return
            except OSError:
                pass
            os.makedirs(os.path.dirname(SIGNAL_FILE), exist_ok=True)
            tmp = SIGNAL_FILE + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                f.write(text)
            os.replace(tmp, SIGNAL_FILE)
            logger.info("Neues KI-Signal uebernommen: %s", d["erstellt"])
        except Exception as e:
            logger.warning("KI-Signal holen fehlgeschlagen: %s", e)

    # ---------- Signal lesen ----------
    def _signal(self):
        try:
            mtime = os.path.getmtime(SIGNAL_FILE)
        except OSError:
            return None
        if self._cache[0] == mtime:
            return self._cache[1]
        try:
            with open(SIGNAL_FILE, encoding="utf-8") as f:
                data = json.load(f)
            if not valid_signal(data):
                raise ValueError("ungueltig")
            data["_erstellt"] = datetime.fromisoformat(data["erstellt"].replace("Z", "+00:00"))
        except Exception as e:  # kaputte Datei -> nichts tun
            logger.warning("KI-Signal unlesbar: %s", e)
            data = None
        self._cache = (mtime, data)
        return data

    @staticmethod
    def _coin(pair: str) -> str:
        return pair.split("/")[0]

    def _wish(self, pair: str):
        """(richtung, anteil, stopp, erstellt) fuer ein Paar oder None."""
        s = self._signal()
        if not s:
            return None
        p = (s.get("positionen") or {}).get(self._coin(pair)) or {}
        richtung = p.get("richtung", "flat")
        if richtung not in ("long", "short", "flat"):
            richtung = "flat"
        anteil = min(0.5, max(0.05, float(p.get("anteil", 0.25) or 0.25)))
        stopp = min(25.0, max(2.0, float(p.get("stopp_prozent", 15) or 15)))
        return richtung, anteil, stopp, s["_erstellt"]

    def leverage(self, pair, current_time, current_rate, proposed_leverage, max_leverage, entry_tag, side, **kwargs) -> float:
        return 1.0

    # ---------- Einstieg ----------
    def populate_indicators(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        return dataframe

    def populate_entry_trend(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        w = self._wish(metadata["pair"])
        if w and datetime.now(timezone.utc) - w[3] < MAX_AGE and len(dataframe):
            col = {"long": "enter_long", "short": "enter_short"}.get(w[0])
            if col:
                i = dataframe.index[-1]
                dataframe.loc[i, col] = 1
                dataframe.loc[i, "enter_tag"] = "ki"
        return dataframe

    def populate_exit_trend(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        return dataframe

    def confirm_trade_entry(self, pair, order_type, amount, rate, time_in_force, current_time, entry_tag, side, **kwargs) -> bool:
        w = self._wish(pair)
        if not w or w[0] != side or current_time - w[3] >= MAX_AGE:
            return False
        # Nach einem Ausstieg erst wieder rein, wenn ein NEUES Signal da ist.
        for t in Trade.get_trades_proxy(pair=pair, is_open=False):
            if t.close_date_utc and t.close_date_utc >= w[3]:
                return False
        return True

    def custom_stake_amount(self, pair, current_time, current_rate, proposed_stake, min_stake, max_stake, leverage, entry_tag, side, **kwargs) -> float:
        w = self._wish(pair)
        if not w:
            return 0
        stake = self.wallets.get_total_stake_amount() * w[1]
        if min_stake and stake < min_stake:
            return 0
        return min(stake, max_stake)

    # ---------- Ausstieg ----------
    def custom_exit(self, pair, trade, current_time, current_rate, current_profit, **kwargs):
        w = self._wish(pair)
        if not w:
            return None
        side = "short" if trade.is_short else "long"
        if w[0] != side:
            return "ki_" + w[0]
        return None

    def custom_stoploss(self, pair, trade, current_time, current_rate, current_profit, after_fill, **kwargs) -> float:
        w = self._wish(pair)
        stopp = w[2] if w else 15.0
        return stoploss_from_open(-stopp / 100, current_profit, is_short=trade.is_short, leverage=trade.leverage) or 0.0001
