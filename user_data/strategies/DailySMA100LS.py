"""
DailySMA100LS - Tages-Trendfolge Long UND Short (Futures) fuer BTC/ETH.

Gespiegelte Version von DailySMA100:
- Long, solange der Tagesschluss ueber dem 100-Tage-Durchschnitt liegt.
- Short, solange der Tagesschluss darunter liegt.
- Notfall-Stop -20 %. Hebel aus "bot_leverage" (Standard 1x).
- "bot_long_only": true in der Konfiguration -> keine NEUEN Shorts mehr.
  Offene Shorts behalten ihre Ausstiegsregel (Schluss ueber der Linie) und ihren Stopp.
Ein Parameter (100), NICHT optimiert.
"""
import talib.abstract as ta
from pandas import DataFrame

from freqtrade.strategy import IStrategy


class DailySMA100LS(IStrategy):
    INTERFACE_VERSION = 3
    timeframe = "1d"
    can_short = True
    minimal_roi = {"0": 100}
    stoploss = -0.20
    use_exit_signal = True
    process_only_new_candles = True
    startup_candle_count = 220

    @property
    def protections(self):
        # Not-Stopp: ab diesem Rueckgang (z. B. 0.30 = 30 %) keine neuen Trades mehr.
        # Nur aktiv, wenn "bot_max_drawdown" in der Konfiguration steht (Live-Betrieb).
        dd = self.config.get("bot_max_drawdown")
        if not dd:
            return []
        return [{
            "method": "MaxDrawdown",
            "lookback_period_candles": 365,
            "trade_limit": 1,
            "stop_duration_candles": 3650,
            "max_allowed_drawdown": float(dd),
        }]

    def leverage(self, pair, current_time, current_rate, proposed_leverage, max_leverage, entry_tag, side, **kwargs) -> float:
        return max(1.0, min(float(self.config.get("bot_leverage", 1)), max_leverage))

    def populate_indicators(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe["sma"] = ta.SMA(dataframe, timeperiod=int(self.config.get("bot_sma_period", 100)))
        allowed = self.config.get("bot_trade_pairs")
        dataframe["tradeable"] = int(allowed is None or metadata["pair"] in allowed)
        return dataframe

    def populate_entry_trend(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        ok = (dataframe["tradeable"] == 1) & (dataframe["volume"] > 0)
        dataframe.loc[ok & (dataframe["close"] > dataframe["sma"]), "enter_long"] = 1
        if not self.config.get("bot_long_only", False):
            dataframe.loc[ok & (dataframe["close"] < dataframe["sma"]), "enter_short"] = 1
        return dataframe

    def populate_exit_trend(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe.loc[(dataframe["close"] < dataframe["sma"]), "exit_long"] = 1
        dataframe.loc[(dataframe["close"] > dataframe["sma"]), "exit_short"] = 1
        return dataframe
