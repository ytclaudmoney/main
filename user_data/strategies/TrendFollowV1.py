"""
TrendFollowV1 - Startstrategie (Platzhalter fuer Schritt 2).

NICHT validiert. Dient nur dazu, dass der Bot im Dry-Run laeuft.
In Schritt 2 wird diese Strategie gegen Alternativen getestet
(mit Gebuehren, Out-of-Sample-Zeitraum) und ersetzt oder angepasst.

Logik:
- Einstieg nur im Aufwaertstrend (Kurs ueber EMA200),
  wenn die schnelle EMA die langsame von unten kreuzt und RSI nicht ueberkauft ist.
- Ausstieg bei Gegen-Kreuzung, harter Stop-Loss -8 %, Trailing-Stop.
"""
from pandas import DataFrame
import talib.abstract as ta
from freqtrade.strategy import IStrategy, IntParameter
from technical import qtpylib


class TrendFollowV1(IStrategy):
    INTERFACE_VERSION = 3
    timeframe = "1h"
    can_short = False

    minimal_roi = {"0": 100}  # kein fester Gewinnausstieg, Trend laufen lassen
    stoploss = -0.08
    trailing_stop = True
    trailing_stop_positive = 0.02
    trailing_stop_positive_offset = 0.05
    trailing_only_offset_is_reached = True

    process_only_new_candles = True
    use_exit_signal = True
    startup_candle_count = 250

    ema_fast = IntParameter(10, 30, default=21, space="buy", optimize=False)
    ema_slow = IntParameter(40, 100, default=55, space="buy", optimize=False)

    def leverage(self, pair: str, current_time, current_rate: float,
                 proposed_leverage: float, max_leverage: float,
                 entry_tag, side: str, **kwargs) -> float:
        """Hebel aus der Konfiguration ("bot_leverage"), Standard 1x.
        Wirkt nur im Futures-Modus (config.futures.json)."""
        wanted = float(self.config.get("bot_leverage", 1))
        return max(1.0, min(wanted, max_leverage))

    def populate_indicators(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe["ema_fast"] = ta.EMA(dataframe, timeperiod=self.ema_fast.value)
        dataframe["ema_slow"] = ta.EMA(dataframe, timeperiod=self.ema_slow.value)
        dataframe["ema200"] = ta.EMA(dataframe, timeperiod=200)
        dataframe["rsi"] = ta.RSI(dataframe, timeperiod=14)
        return dataframe

    def populate_entry_trend(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe.loc[
            (dataframe["close"] > dataframe["ema200"])
            & qtpylib.crossed_above(dataframe["ema_fast"], dataframe["ema_slow"])
            & (dataframe["rsi"] < 70)
            & (dataframe["volume"] > 0),
            "enter_long",
        ] = 1
        return dataframe

    def populate_exit_trend(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe.loc[
            qtpylib.crossed_below(dataframe["ema_fast"], dataframe["ema_slow"])
            & (dataframe["volume"] > 0),
            "exit_long",
        ] = 1
        return dataframe
