import type { Candle, CandleInterval } from "@stock/shared";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  TickMarkType,
  createChart,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { formatCandleTime, formatTick, fromChartTime, isIntraday, toChartTime, type TickUnit } from "./candle-time";

export type ChartType = "candle" | "line";

const TICK_UNITS: Record<TickMarkType, TickUnit> = {
  [TickMarkType.Year]: "year",
  [TickMarkType.Month]: "month",
  [TickMarkType.DayOfMonth]: "day",
  [TickMarkType.Time]: "time",
  [TickMarkType.TimeWithSeconds]: "time",
};

const compactNumber = new Intl.NumberFormat("ko-KR", { notation: "compact", maximumFractionDigits: 1 });
const priceFormat = {
  type: "custom",
  minMove: 1,
  formatter: (price: number) => Math.round(price).toLocaleString("ko-KR"),
} as const;
const volumeFormat = {
  type: "custom",
  minMove: 1,
  formatter: (volume: number) => compactNumber.format(volume),
} as const;

const toTime = (candle: Candle) => toChartTime(candle.time) as UTCTimestamp;
/** 시각은 항상 toTime으로 넘기므로 차트가 돌려주는 값도 숫자다. */
const toEpoch = (time: Time) => fromChartTime(time as UTCTimestamp);

/**
 * lightweight-charts 인스턴스를 감싼다.
 * onFocus에는 십자선이 가리키는 봉을, 십자선이 없으면 마지막 봉을 전달한다.
 */
export function createChartView(container: HTMLElement, onFocus: (candle: Candle | null) => void) {
  const css = getComputedStyle(container);
  const color = (name: string) => css.getPropertyValue(name).trim();
  const up = color("--up");
  const down = color("--down");
  const border = color("--border");

  const chart = createChart(container, {
    autoSize: true,
    layout: {
      background: { type: ColorType.Solid, color: color("--panel") },
      textColor: color("--muted"),
      fontFamily: css.fontFamily,
      panes: { separatorColor: border, separatorHoverColor: border },
    },
    grid: { vertLines: { color: border }, horzLines: { color: border } },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: { labelBackgroundColor: border },
      horzLine: { labelBackgroundColor: border },
    },
    rightPriceScale: { borderColor: border },
    timeScale: {
      borderColor: border,
      barSpacing: 8,
      rightOffset: 3,
      secondsVisible: false,
      tickMarkFormatter: (time: Time, type: TickMarkType) => formatTick(toEpoch(time), TICK_UNITS[type]),
    },
    // 모바일에서 차트 위를 세로로 밀면 페이지가 스크롤되게 한다.
    handleScroll: { vertTouchDrag: false },
  });

  const candleSeries = chart.addSeries(CandlestickSeries, {
    upColor: up,
    downColor: down,
    borderUpColor: up,
    borderDownColor: down,
    wickUpColor: up,
    wickDownColor: down,
    priceFormat,
  });
  const lineSeries = chart.addSeries(LineSeries, {
    color: color("--accent"),
    lineWidth: 2,
    visible: false,
    priceFormat,
  });
  const volumeSeries = chart.addSeries(HistogramSeries, { priceFormat: volumeFormat, priceLineVisible: false }, 1);
  const [pricePane, volumePane] = chart.panes();
  pricePane.setStretchFactor(3);
  volumePane.setStretchFactor(1);

  const candlePoint = (candle: Candle) => ({
    time: toTime(candle),
    open: candle.open,
    high: candle.high,
    low: candle.low,
    close: candle.close,
  });
  const linePoint = (candle: Candle) => ({ time: toTime(candle), value: candle.close });
  const volumePoint = (candle: Candle) => ({
    time: toTime(candle),
    value: candle.volume,
    color: candle.close >= candle.open ? up : down,
  });

  let candlesByTime = new Map<number, Candle>();
  let last: Candle | null = null;
  let hoveredTime: number | null = null;

  function notifyFocus() {
    onFocus((hoveredTime !== null && candlesByTime.get(hoveredTime)) || last);
  }

  chart.subscribeCrosshairMove(({ time }: MouseEventParams) => {
    hoveredTime = time === undefined ? null : toEpoch(time);
    notifyFocus();
  });

  return {
    setInterval(interval: CandleInterval) {
      chart.applyOptions({
        timeScale: { timeVisible: isIntraday(interval) },
        localization: { timeFormatter: (time: Time) => formatCandleTime(toEpoch(time), interval) },
      });
    },
    setType(type: ChartType) {
      candleSeries.applyOptions({ visible: type === "candle" });
      lineSeries.applyOptions({ visible: type === "line" });
    },
    /** 봉 전체를 바꾼다. resetView가 false면 사용자가 보던 확대·이동 상태를 유지한다. */
    setCandles(candles: Candle[], resetView: boolean) {
      candlesByTime = new Map(candles.map((candle) => [candle.time, candle]));
      last = candles.at(-1) ?? null;
      candleSeries.setData(candles.map(candlePoint));
      lineSeries.setData(candles.map(linePoint));
      volumeSeries.setData(candles.map(volumePoint));
      if (resetView) {
        chart.timeScale().resetTimeScale();
        chart.priceScale("right").applyOptions({ autoScale: true });
      }
      notifyFocus();
    },
    /** 마지막 봉을 갱신하거나 새 봉을 추가한다. */
    updateCandle(candle: Candle) {
      candlesByTime.set(candle.time, candle);
      last = candle;
      candleSeries.update(candlePoint(candle));
      lineSeries.update(linePoint(candle));
      volumeSeries.update(volumePoint(candle));
      notifyFocus();
    },
    destroy: () => chart.remove(),
  };
}

export type ChartView = ReturnType<typeof createChartView>;
