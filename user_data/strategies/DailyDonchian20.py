"""
DailyDonchian20 - Ausbruchs-Trendfolge auf Tageskerzen (fuer BTC/ETH).

Klassische Turtle-Regel "System 1":
- Kaufen, wenn der Tagesschluss ueber das Hoch der letzten 20 Tage steigt.
- Verkaufen, wenn er unter das Tief der letzten 10 Tage faellt.
- Notfall-Stop -20 %.
Klassische Werte, NICHT optimiert.
"""
from pandas import DataFrame

from freqtrade.strategy import IStrategy


class DailyDonchian20(IStrategy):
    INTERFACE_VERSION = 3
    timeframe = "1d"
    can_short = False
    minimal_roi = {"0": 100}
    stoploss = -0.20
    use_exit_signal = True
    process_only_new_candles = True
    startup_candle_count = 30

    def leverage(self, pair, current_time, current_rate, proposed_leverage, max_leverage, entry_tag, side, **kwargs) -> float:
        return max(1.0, min(float(self.config.get("bot_leverage", 1)), max_leverage))

    def populate_indicators(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe["dc_high"] = dataframe["high"].rolling(20).max().shift(1)
        dataframe["dc_low"] = dataframe["low"].rolling(10).min().shift(1)
        return dataframe

    def populate_entry_trend(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe.loc[(dataframe["close"] > dataframe["dc_high"]) & (dataframe["volume"] > 0), "enter_long"] = 1
        return dataframe

    def populate_exit_trend(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe.loc[(dataframe["close"] < dataframe["dc_low"]), "exit_long"] = 1
        return dataframe
