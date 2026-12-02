"""
RegimeTrend4h - Trendfolge auf 4h mit Markt-Filter.

Idee (bekannt aus Trendfolge-Literatur, z. B. "Time-Series Momentum"):
- Nur kaufen, wenn der Gesamtmarkt (BTC, Tageskerzen) ueber seinem 200-Tage-Durchschnitt liegt.
- Einstieg, wenn das Paar selbst im Aufwaertstrend ist (EMA50 > EMA200 auf 4h)
  und der Kurs von unten ueber die EMA20 steigt (Ruecksetzer im Trend vorbei).
- Ausstieg ueber Chandelier-Stop: hoechster Kurs seit Einstieg minus 3 x ATR.
  Kein Ausstiegssignal (das hat bei V1 fast nur Verluste gebracht).
- Notfall-Stop -15 %.
Parameter sind bewusst Standardwerte und NICHT optimiert (Schutz vor Ueberanpassung).
"""
from datetime import datetime

import talib.abstract as ta
from pandas import DataFrame
from technical import qtpylib

from freqtrade.persistence import Trade
from freqtrade.strategy import IStrategy, informative, stoploss_from_absolute


class RegimeTrend4h(IStrategy):
    INTERFACE_VERSION = 3
    timeframe = "4h"
    can_short = False

    minimal_roi = {"0": 100}
    stoploss = -0.15
    use_custom_stoploss = True
    trailing_stop = False
    use_exit_signal = False
    process_only_new_candles = True
    startup_candle_count = 1250  # ~208 Tage fuer SMA200 auf Tageskerzen

    atr_mult = 3.0

    @informative("1d", "BTC/{stake}")
    def populate_indicators_btc_1d(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe["sma200"] = ta.SMA(dataframe, timeperiod=200)
        return dataframe

    def leverage(self, pair, current_time, current_rate, proposed_leverage, max_leverage, entry_tag, side, **kwargs) -> float:
        return max(1.0, min(float(self.config.get("bot_leverage", 1)), max_leverage))

    def populate_indicators(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe["ema20"] = ta.EMA(dataframe, timeperiod=20)
        dataframe["ema50"] = ta.EMA(dataframe, timeperiod=50)
        dataframe["ema200"] = ta.EMA(dataframe, timeperiod=200)
        dataframe["atr"] = ta.ATR(dataframe, timeperiod=14)
        dataframe["regime_ok"] = (dataframe["btc_usdt_close_1d"] > dataframe["btc_usdt_sma200_1d"]).astype(int)
        return dataframe

    def populate_entry_trend(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe.loc[
            (dataframe["regime_ok"] == 1)
            & (dataframe["ema50"] > dataframe["ema200"])
            & (dataframe["close"] > dataframe["ema200"])
            & qtpylib.crossed_above(dataframe["close"], dataframe["ema20"])
            & (dataframe["volume"] > 0),
            "enter_long",
        ] = 1
        return dataframe

    def populate_exit_trend(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        return dataframe

    def custom_stoploss(self, pair: str, trade: Trade, current_time: datetime, current_rate: float,
                        current_profit: float, after_fill: bool, **kwargs) -> float | None:
        df, _ = self.dp.get_analyzed_dataframe(pair, self.timeframe)
        if df is None or df.empty:
            return None
        atr = df["atr"].iat[-1]
        stop_price = max(trade.max_rate or 0.0, trade.open_rate) - self.atr_mult * atr
        return stoploss_from_absolute(stop_price, current_rate, is_short=trade.is_short, leverage=trade.leverage)
