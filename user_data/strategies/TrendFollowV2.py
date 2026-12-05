"""
TrendFollowV2 - V1 mit zwei Korrekturen aus dem ersten Backtest:
1. Kein EMA-Ausstiegssignal mehr (654 Trades, fast nur Verluste).
2. BTC-Markt-Filter: nur kaufen, wenn BTC ueber dem 200-Tage-Durchschnitt liegt.
Sonst identisch zu V1 (1h, Stop-Loss -8 %, Trailing-Stop).
"""
import talib.abstract as ta
from pandas import DataFrame
from technical import qtpylib

from freqtrade.strategy import IStrategy, informative


class TrendFollowV2(IStrategy):
    INTERFACE_VERSION = 3
    timeframe = "1h"
    can_short = False

    minimal_roi = {"0": 100}
    stoploss = -0.08
    trailing_stop = True
    trailing_stop_positive = 0.02
    trailing_stop_positive_offset = 0.05
    trailing_only_offset_is_reached = True
    use_exit_signal = False
    process_only_new_candles = True
    startup_candle_count = 4900  # ~204 Tage fuer SMA200 auf Tageskerzen

    @informative("1d", "BTC/{stake}")
    def populate_indicators_btc_1d(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe["sma200"] = ta.SMA(dataframe, timeperiod=200)
        return dataframe

    def leverage(self, pair, current_time, current_rate, proposed_leverage, max_leverage, entry_tag, side, **kwargs) -> float:
        return max(1.0, min(float(self.config.get("bot_leverage", 1)), max_leverage))

    def populate_indicators(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe["ema_fast"] = ta.EMA(dataframe, timeperiod=21)
        dataframe["ema_slow"] = ta.EMA(dataframe, timeperiod=55)
        dataframe["ema200"] = ta.EMA(dataframe, timeperiod=200)
        dataframe["rsi"] = ta.RSI(dataframe, timeperiod=14)
        dataframe["regime_ok"] = (dataframe["btc_usdt_close_1d"] > dataframe["btc_usdt_sma200_1d"]).astype(int)
        return dataframe

    def populate_entry_trend(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe.loc[
            (dataframe["regime_ok"] == 1)
            & (dataframe["close"] > dataframe["ema200"])
            & qtpylib.crossed_above(dataframe["ema_fast"], dataframe["ema_slow"])
            & (dataframe["rsi"] < 70)
            & (dataframe["volume"] > 0),
            "enter_long",
        ] = 1
        return dataframe

    def populate_exit_trend(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        return dataframe
