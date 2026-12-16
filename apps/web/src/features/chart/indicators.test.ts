import type { Candle } from "@stock/shared";
import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "./indicator-settings";
import { bollinger, computeIndicators, ema, macd, missingIndicators, rsi, sma } from "./indicators";

describe("sma", () => {
  it("기간이 찰 때까지 null이고 이후 구간 평균을 낸다", () => {
    expect(sma([1, 2, 3, 4, 5], 3)).toEqual([null, null, 2, 3, 4]);
  });
  it("봉이 모자라면 모두 null이다", () => {
    expect(sma([1, 2], 3)).toEqual([null, null]);
  });
});

describe("ema", () => {
  it("단순평균에서 시작해 가중치를 적용한다", () => {
    expect(ema([1, 2, 3, 4, 8], 3)).toEqual([null, null, 2, 3, 5.5]);
  });
  it("앞쪽 null 다음부터 기간을 센다", () => {
    expect(ema([null, null, 2, 4, 6], 2)).toEqual([null, null, null, 3, 5]);
  });
});

describe("rsi", () => {
  it("Wilder 평활을 적용한다", () => {
    // 첫 구간 평균 상승 1, 하락 0.5 → 66.67, 다음 봉에서 상승 1.5, 하락 0.25 → 85.71
    const values = rsi([10, 12, 11, 13], 2);
    expect(values.slice(0, 2)).toEqual([null, null]);
    expect(values[2]).toBeCloseTo(66.667, 2);
    expect(values[3]).toBeCloseTo(85.714, 2);
  });
  it("계속 오르면 100, 내리면 0, 움직임이 없으면 50이다", () => {
    expect(rsi([1, 2, 3, 4], 2).at(-1)).toBe(100);
    expect(rsi([4, 3, 2, 1], 2).at(-1)).toBe(0);
    expect(rsi([5, 5, 5, 5], 2).at(-1)).toBe(50);
  });
});

describe("macd", () => {
  it("장기 기간부터 MACD를, 시그널 기간이 더 지나면 히스토그램을 낸다", () => {
    const result = macd([1, 2, 3, 4, 5, 6], 2, 3, 2);
    // 1씩 오르는 값에서 EMA는 (기간-1)/2만큼 늦으므로 차이는 0.5로 일정하다.
    expect(result.line.slice(0, 2)).toEqual([null, null]);
    result.line.slice(2).forEach((value) => expect(value).toBeCloseTo(0.5));
    expect(result.signal.slice(0, 3)).toEqual([null, null, null]);
    expect(result.histogram.at(-1)).toBeCloseTo(0);
  });
});

describe("bollinger", () => {
  it("모집단 표준편차의 배수만큼 벌어진다", () => {
    const { upper, middle, lower } = bollinger([2, 4, 4, 4, 5, 5, 7, 9], 8, 2);
    expect([upper.at(-1), middle.at(-1), lower.at(-1)]).toEqual([9, 5, 1]);
    expect(upper[6]).toBeNull();
  });
});

describe("computeIndicators", () => {
  const candles: Candle[] = [1, 2, 3].map((close, time) => ({ time, open: 1, high: 1, low: 1, close, volume: 1 }));
  const all = {
    ma: { enabled: true, periods: [2, 3] },
    bollinger: { ...DEFAULT_SETTINGS.bollinger, enabled: true },
    rsi: { ...DEFAULT_SETTINGS.rsi, enabled: true },
    macd: { ...DEFAULT_SETTINGS.macd, enabled: true },
  };

  it("켜진 지표만 봉과 같은 길이로 계산한다", () => {
    const lines = computeIndicators(candles, { ...all, bollinger: DEFAULT_SETTINGS.bollinger, macd: DEFAULT_SETTINGS.macd });
    expect(lines.map((line) => line.id)).toEqual(["ma2", "ma3", "rsi"]);
    expect(lines.every((line) => line.values.length === 3)).toBe(true);
  });
  it("봉이 없어도 선 구성은 같다", () => {
    const ids = (items: Candle[]) => computeIndicators(items, all).map((line) => line.id);
    expect(ids([])).toEqual(ids(candles));
  });
  it("봉이 모자라 한 번도 계산하지 못한 지표만 알려 준다", () => {
    const closes = (count: number): Candle[] => Array.from({ length: count }, (_, time) => ({ ...candles[0], time }));
    const missing = (count: number) => missingIndicators(computeIndicators(closes(count), all));
    expect(missing(2)).toEqual(["MA3", "볼린저 밴드", "RSI(14)", "히스토그램", "MACD(12,26)", "시그널(9)"]);
    expect(missing(26)).toEqual(["히스토그램", "시그널(9)"]);
    expect(missing(34)).toEqual([]);
  });
});
