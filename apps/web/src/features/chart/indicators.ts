import type { Candle } from "@stock/shared";
import type { IndicatorSettings } from "./indicator-settings";

/** 입력과 길이가 같고, 계산에 필요한 봉이 모자란 구간은 null이다. */
export type Values = (number | null)[];

export function sma(values: number[], period: number): Values {
  let sum = 0;
  return values.map((value, index) => {
    sum += value;
    if (index >= period) sum -= values[index - period];
    return index >= period - 1 ? sum / period : null;
  });
}

/** 첫 값은 단순평균으로 시작한다. 앞쪽의 null은 건너뛴다. */
export function ema(values: Values, period: number): Values {
  const weight = 2 / (period + 1);
  let seedSum = 0;
  let count = 0;
  let previous = 0;
  return values.map((value) => {
    if (value === null) return null;
    count += 1;
    if (count < period) {
      seedSum += value;
      return null;
    }
    previous = count === period ? (seedSum + value) / period : value * weight + previous * (1 - weight);
    return previous;
  });
}

/** Wilder 방식 RSI */
export function rsi(values: number[], period: number): Values {
  let gain = 0;
  let loss = 0;
  return values.map((value, index) => {
    if (index === 0) return null;
    const change = value - values[index - 1];
    const up = Math.max(change, 0);
    const down = Math.max(-change, 0);
    if (index <= period) {
      gain += up / period;
      loss += down / period;
      if (index < period) return null;
    } else {
      gain = (gain * (period - 1) + up) / period;
      loss = (loss * (period - 1) + down) / period;
    }
    // 가격이 전혀 움직이지 않았으면 중립으로 본다.
    return gain + loss === 0 ? 50 : (100 * gain) / (gain + loss);
  });
}

export function macd(values: number[], fast: number, slow: number, signalPeriod: number) {
  const fastLine = ema(values, fast);
  const slowLine = ema(values, slow);
  const line = subtract(fastLine, slowLine);
  const signal = ema(line, signalPeriod);
  return { line, signal, histogram: subtract(line, signal) };
}

const subtract = (left: Values, right: Values): Values =>
  left.map((value, index) => {
    const other = right[index];
    return value === null || other === null ? null : value - other;
  });

/** 모집단 표준편차를 쓴다. */
export function bollinger(values: number[], period: number, multiplier: number) {
  const middle = sma(values, period);
  const band = (direction: 1 | -1): Values =>
    middle.map((mean, index) => {
      if (mean === null) return null;
      const window = values.slice(index - period + 1, index + 1);
      const variance = window.reduce((sum, value) => sum + (value - mean) ** 2, 0) / period;
      return mean + direction * multiplier * Math.sqrt(variance);
    });
  return { upper: band(1), middle, lower: band(-1) };
}

export type IndicatorPane = "price" | "rsi" | "macd";

export interface IndicatorLine {
  id: string;
  label: string;
  pane: IndicatorPane;
  kind: "line" | "histogram";
  color: string;
  values: Values;
}

// 상승(빨강)·하락(파랑)과 헷갈리지 않는 색만 쓴다.
const MA_COLORS = ["#4ecb8f", "#e58ad8", "#f2a154", "#a898ff"];
const BOLLINGER_COLOR = "#58bfc6";

/** 켜진 지표를 그릴 선 목록으로 바꾼다. 선의 구성은 설정으로만 정해지고 봉 개수와는 무관하다. */
export function computeIndicators(candles: Candle[], settings: IndicatorSettings): IndicatorLine[] {
  const closes = candles.map((candle) => candle.close);
  const lines: IndicatorLine[] = [];
  const add = (
    pane: IndicatorPane,
    id: string,
    label: string,
    color: string,
    values: Values,
    kind: IndicatorLine["kind"] = "line",
  ) => lines.push({ id, label, pane, kind, color, values });

  if (settings.ma.enabled) {
    settings.ma.periods.forEach((period, index) =>
      add("price", `ma${period}`, `MA${period}`, MA_COLORS[index % MA_COLORS.length], sma(closes, period)),
    );
  }
  if (settings.bollinger.enabled) {
    const { period, multiplier } = settings.bollinger;
    const { upper, middle, lower } = bollinger(closes, period, multiplier);
    add("price", "bb-upper", "볼린저 상단", BOLLINGER_COLOR, upper);
    add("price", "bb-middle", "중심", BOLLINGER_COLOR, middle);
    add("price", "bb-lower", "하단", BOLLINGER_COLOR, lower);
  }
  if (settings.rsi.enabled) {
    const { period } = settings.rsi;
    add("rsi", "rsi", `RSI(${period})`, "#a898ff", rsi(closes, period));
  }
  if (settings.macd.enabled) {
    const { fast, slow, signal: signalPeriod } = settings.macd;
    const { line, signal, histogram } = macd(closes, fast, slow, signalPeriod);
    add("macd", "macd-histogram", "히스토그램", "#95a0af", histogram, "histogram");
    add("macd", "macd", `MACD(${fast},${slow})`, "#4ecb8f", line);
    add("macd", "macd-signal", `시그널(${signalPeriod})`, "#f2a154", signal);
  }
  return lines;
}

/** 봉이 모자라 한 번도 계산하지 못한 지표의 이름 */
export function missingIndicators(lines: IndicatorLine[]): string[] {
  const missing = lines.filter(({ values }) => (values.at(-1) ?? null) === null);
  // 볼린저 밴드의 세 선은 필요한 봉 수가 같아 하나로 묶는다.
  return [...new Set(missing.map(({ id, label }) => (id.startsWith("bb-") ? "볼린저 밴드" : label)))];
}

export function formatIndicator(value: number, pane: IndicatorPane): string {
  const digits = pane === "price" ? 0 : 1;
  return value.toLocaleString("ko-KR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
