"""
ScalpMeanRev5m - viele kurze Trades (Scalping) auf 5-Minuten-Kerzen.

Idee: kurze Ueberreaktionen nach unten im Aufwaertstrend kaufen und schnell wieder verkaufen.
- Filter: BTC (Tageskerzen) ueber 200-Tage-Durchschnitt, Paar selbst (1h) ueber EMA200.
- Einstieg: Kurs schliesst unter dem unteren Bollinger-Band (20, 2) und RSI(14) < 30.
- Ausstieg: Kurs erreicht die Bollinger-Mitte, oder Gewinnziel laut ROI-Tabelle
  (+1.2 % sofort, +0.8 % nach 30 min, +0.5 % nach 60 min, 0 % nach 3 h), Stop-Loss -2 %.
ROI-Werte sind NACH Gebuehren gerechnet. Parameter NICHT optimiert.
"""
import talib.abstract as ta
from pandas import DataFrame
from technical import qtpylib

from freqtrade.strategy import IStrategy, informative


class ScalpMeanRev5m(IStrategy):
    INTERFACE_VERSION = 3
    timeframe = "5m"
    can_short = False

    minimal_roi = {"0": 0.012, "30": 0.008, "60": 0.005, "180": 0.0}
    stoploss = -0.02
    trailing_stop = False
    use_exit_signal = True
    exit_profit_only = False
    process_only_new_candles = True
    startup_candle_count = 300

    @informative("1d", "BTC/{stake}")
    def populate_indicators_btc_1d(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe["sma200"] = ta.SMA(dataframe, timeperiod=200)
        return dataframe

    @informative("1h")
    def populate_indicators_1h(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe["ema200"] = ta.EMA(dataframe, timeperiod=200)
        return dataframe

    def leverage(self, pair, current_time, current_rate, proposed_leverage, max_leverage, entry_tag, side, **kwargs) -> float:
        return max(1.0, min(float(self.config.get("bot_leverage", 1)), max_leverage))

    def populate_indicators(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        bb = qtpylib.bollinger_bands(qtpylib.typical_price(dataframe), window=20, stds=2)
        dataframe["bb_lower"] = bb["lower"]
        dataframe["bb_mid"] = bb["mid"]
        dataframe["rsi"] = ta.RSI(dataframe, timeperiod=14)
        dataframe["regime_ok"] = (
            (dataframe["btc_usdt_close_1d"] > dataframe["btc_usdt_sma200_1d"])
            & (dataframe["close_1h"] > dataframe["ema200_1h"])
        ).astype(int)
        return dataframe

    def populate_entry_trend(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe.loc[
            (dataframe["regime_ok"] == 1)
            & (dataframe["close"] < dataframe["bb_lower"])
            & (dataframe["rsi"] < 30)
            & (dataframe["volume"] > 0),
            "enter_long",
        ] = 1
        return dataframe

    def populate_exit_trend(self, dataframe: DataFrame, metadata: dict) -> DataFrame:
        dataframe.loc[(dataframe["close"] > dataframe["bb_mid"]), "exit_long"] = 1
        return dataframe
