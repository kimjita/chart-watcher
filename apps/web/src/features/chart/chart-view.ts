import type { Candle, CandleInterval } from "@stock/shared";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  TickMarkType,
  createChart,
  type ISeriesApi,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
} from "lightweight-charts";
import { formatCandleTime, formatTick, fromChartTime, isIntraday, toChartTime, type TickUnit } from "./candle-time";
import type { IndicatorSettings } from "./indicator-settings";
import { computeIndicators, formatIndicator, missingIndicators, type IndicatorLine, type IndicatorPane } from "./indicators";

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

/** 십자선 위치(없으면 마지막 봉)의 봉과 지표 값 */
export interface Focus {
  candle: Candle;
  /** 지표 선의 id별 표시 값. 아직 계산할 수 없는 봉이면 그 id가 없다. */
  indicators: Record<string, string>;
  /** 전체 봉 개수와, 봉이 모자라 계산하지 못한 지표의 이름 */
  candleCount: number;
  missing: string[];
}

interface DrawnIndicator {
  line: IndicatorLine;
  series: ISeriesApi<"Line"> | ISeriesApi<"Histogram">;
}

const toTime = (candle: Candle) => toChartTime(candle.time) as UTCTimestamp;
/** 시각은 항상 toTime으로 넘기므로 차트가 돌려주는 값도 숫자다. */
const toEpoch = (time: Time) => fromChartTime(time as UTCTimestamp);

/**
 * lightweight-charts 인스턴스를 감싼다.
 * onFocus에는 십자선이 가리키는 봉을, 십자선이 없으면 마지막 봉을 전달한다.
 */
export function createChartView(container: HTMLElement, onFocus: (focus: Focus | null) => void) {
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

  let candles: Candle[] = [];
  let indexByTime = new Map<number, number>();
  let settings: IndicatorSettings | null = null;
  let drawn: DrawnIndicator[] = [];
  let hoveredTime: number | null = null;

  function notifyFocus() {
    const index = (hoveredTime !== null ? indexByTime.get(hoveredTime) : undefined) ?? candles.length - 1;
    const candle = candles[index];
    if (!candle) return onFocus(null);
    const lines = drawn.map(({ line }) => line);
    const indicators: Focus["indicators"] = {};
    for (const { id, pane, values } of lines) {
      const value = values[index] ?? null;
      if (value !== null) indicators[id] = formatIndicator(value, pane);
    }
    onFocus({ candle, indicators, candleCount: candles.length, missing: missingIndicators(lines) });
  }

  function indicatorPoint(line: IndicatorLine, index: number) {
    const time = toTime(candles[index]);
    const value = line.values[index];
    if (value === null) return { time };
    return line.kind === "histogram" ? { time, value, color: value >= 0 ? up : down } : { time, value };
  }

  function addIndicatorSeries(line: IndicatorLine, paneIndex: number): DrawnIndicator["series"] {
    const { pane, color: lineColor } = line;
    const common = {
      priceLineVisible: false,
      // 가격 축에는 현재가만 남기고 지표 값은 범례로 보여 준다.
      lastValueVisible: pane !== "price",
      priceFormat:
        pane === "price"
          ? priceFormat
          : ({ type: "custom", minMove: 0.1, formatter: (value: number) => formatIndicator(value, pane) } as const),
    };
    if (line.kind === "histogram") return chart.addSeries(HistogramSeries, { ...common, lastValueVisible: false }, paneIndex);

    const series = chart.addSeries(
      LineSeries,
      { ...common, color: lineColor, lineWidth: 1, crosshairMarkerVisible: false },
      paneIndex,
    );
    if (pane === "rsi") {
      series.applyOptions({ autoscaleInfoProvider: () => ({ priceRange: { minValue: 0, maxValue: 100 } }) });
      // 기본 여백은 커서 RSI에 없는 120 눈금이 생긴다.
      series.priceScale().applyOptions({ scaleMargins: { top: 0.08, bottom: 0.08 } });
      for (const price of [30, 70]) {
        series.createPriceLine({ price, color: color("--muted"), lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: false });
      }
    }
    return series;
  }

  /** 지표 구성이 바뀌면 시리즈를 새로 만든다. 비게 된 하단 패널은 차트가 알아서 없앤다. */
  function rebuildIndicators() {
    drawn.forEach(({ series }) => chart.removeSeries(series));
    drawn = [];
    if (!settings) return;
    const paneIndexes = new Map<IndicatorPane, number>([["price", 0]]);
    for (const line of computeIndicators(candles, settings)) {
      const paneIndex = paneIndexes.get(line.pane) ?? chart.panes().length;
      paneIndexes.set(line.pane, paneIndex);
      drawn.push({ line, series: addIndicatorSeries(line, paneIndex) });
    }
    chart.panes().forEach((pane, index) => pane.setStretchFactor(index === 0 ? 3 : 1));
    drawIndicators();
  }

  function drawIndicators() {
    for (const { line, series } of drawn) series.setData(candles.map((_, index) => indicatorPoint(line, index)));
  }

  function recompute() {
    if (!settings) return;
    const lines = computeIndicators(candles, settings);
    drawn = drawn.map(({ series }, index) => ({ series, line: lines[index] }));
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
    setIndicators(next: IndicatorSettings) {
      settings = next;
      rebuildIndicators();
      notifyFocus();
    },
    /** 봉 전체를 바꾼다. resetView가 false면 사용자가 보던 확대·이동 상태를 유지한다. */
    setCandles(next: Candle[], resetView: boolean) {
      candles = [...next];
      indexByTime = new Map(candles.map((candle, index) => [candle.time, index]));
      candleSeries.setData(candles.map(candlePoint));
      lineSeries.setData(candles.map(linePoint));
      volumeSeries.setData(candles.map(volumePoint));
      recompute();
      drawIndicators();
      if (resetView) {
        chart.timeScale().resetTimeScale();
        chart.priceScale("right").applyOptions({ autoScale: true });
      }
      notifyFocus();
    },
    /** 마지막 봉을 갱신하거나 새 봉을 추가한다. */
    updateCandle(candle: Candle) {
      const index = indexByTime.get(candle.time) ?? candles.length;
      candles[index] = candle;
      indexByTime.set(candle.time, index);
      candleSeries.update(candlePoint(candle));
      lineSeries.update(linePoint(candle));
      volumeSeries.update(volumePoint(candle));
      recompute();
      for (const { line, series } of drawn) series.update(indicatorPoint(line, index));
      notifyFocus();
    },
    destroy: () => chart.remove(),
  };
}

export type ChartView = ReturnType<typeof createChartView>;
