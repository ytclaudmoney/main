"""
DonchianBreakout - Ausbruchs-Trendfolge (Turtle-Prinzip) auf 4h mit Markt-Filter.

- Nur kaufen, wenn BTC (Tageskerzen) ueber dem 200-Tage-Durchschnitt liegt.
- Einstieg, wenn der Schlusskurs ueber das Hoch der letzten 55 Kerzen (~9 Tage) ausbricht.
- Ausstieg, wenn der Kurs unter das Tief der letzten 20 Kerzen faellt (klassische Turtle-Regel),
  plus Chandelier-Stop (Hoch seit Einstieg minus 3 x ATR) als Absicherung.
- Notfall-Stop -15 %.
Parameter: klassische Turtle-Werte, NICHT optimiert.
"""
from datetime import datetime

import talib.abstract as ta
from pandas import DataFrame

from freqtrade.persistence import Trade
from freqtrade.strategy import IStrategy, informative, stoploss_from_absolute


class DonchianBreakout(IStrategy):
    INTERFACE_VERSION = 3
    timeframe = "4h"
    can_short = False

    minimal_roi = {"0": 100}
    stoploss = -0.15
    use_custom_stoploss = True
    use_exit_signal = True
    exit_profit_only = False
    process_only_new_candles = True
    startup_candle_count = 1250

    entry_len = 55
    exit_len = 20
    atr_mult = 3.0

    @informative("1d", "BTC/{stake}")
    def populate_indicators_btc_1d(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe["sma200"] = ta.SMA(dataframe, timeperiod=200)
        return dataframe

    def leverage(self, pair, current_time, current_rate, proposed_leverage, max_leverage, entry_tag, side, **kwargs) -> float:
        return max(1.0, min(float(self.config.get("bot_leverage", 1)), max_leverage))

    def populate_indicators(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        # shift(1): nur abgeschlossene Vorperioden, kein Blick in die Zukunft
        dataframe["dc_high"] = dataframe["high"].rolling(self.entry_len).max().shift(1)
        dataframe["dc_low"] = dataframe["low"].rolling(self.exit_len).min().shift(1)
        dataframe["atr"] = ta.ATR(dataframe, timeperiod=14)
        dataframe["regime_ok"] = (dataframe["btc_usdt_close_1d"] > dataframe["btc_usdt_sma200_1d"]).astype(int)
        return dataframe

    def populate_entry_trend(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe.loc[
            (dataframe["regime_ok"] == 1)
            & (dataframe["close"] > dataframe["dc_high"])
            & (dataframe["volume"] > 0),
            "enter_long",
        ] = 1
        return dataframe

    def populate_exit_trend(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe.loc[(dataframe["close"] < dataframe["dc_low"]), "exit_long"] = 1
        return dataframe

    def custom_stoploss(self, pair: str, trade: Trade, current_time: datetime, current_rate: float,
                        current_profit: float, after_fill: bool, **kwargs) -> float | None:
        df, _ = self.dp.get_analyzed_dataframe(pair, self.timeframe)
        if df is None or df.empty:
            return None
        stop_price = max(trade.max_rate or 0.0, trade.open_rate) - self.atr_mult * df["atr"].iat[-1]
        return stoploss_from_absolute(stop_price, current_rate, is_short=trade.is_short, leverage=trade.leverage)
