import type { Candle, CandleInterval, Quote } from "@stock/shared";
import { describe, expect, it } from "vitest";
import { applyQuote, mergeSnapshot, type LiveCandles } from "./live-candles";

const kst = (text: string) => Date.parse(`${text}+09:00`) / 1000;
const quote = (time: string, price: number, volume: number): Quote => ({
  code: "005930", price, change: 0, changeRate: 0, volume, time: kst(time),
});
const candle = (time: string, volume: number, price = 100): Candle => ({
  time: kst(time), open: price, high: price, low: price, close: price, volume,
});
const play = (state: LiveCandles, interval: CandleInterval, ...quotes: Quote[]) =>
  quotes.reduce((acc, item) => applyQuote(acc, item, interval), state);

describe("applyQuote", () => {
  const minute: LiveCandles = {
    candles: [candle("2026-03-12T10:00:00", 50)],
    baseline: { time: kst("2026-03-12T10:00:10"), volume: 1000 },
  };

  it("같은 분봉에는 누적 거래량의 증가분만 더하고 고가·저가·종가를 갱신한다", () => {
    const { candles } = play(
      minute, "1m",
      quote("2026-03-12T10:00:20", 110, 1010),
      quote("2026-03-12T10:00:30", 90, 1030),
      quote("2026-03-12T10:00:40", 95, 1030),
    );
    expect(candles).toEqual([
      { time: kst("2026-03-12T10:00:00"), open: 100, high: 110, low: 90, close: 95, volume: 80 },
    ]);
  });

  it("구간이 바뀌면 증가분으로 새 봉을 만들고 이전 봉은 그대로 둔다", () => {
    const { candles } = play(
      minute, "1m",
      quote("2026-03-12T10:01:00", 105, 1005),
      quote("2026-03-12T10:01:30", 103, 1012),
    );
    expect(candles).toEqual([
      minute.candles[0],
      { time: kst("2026-03-12T10:01:00"), open: 105, high: 105, low: 103, close: 103, volume: 12 },
    ]);
  });

  it("날짜가 바뀌면 누적 거래량 전체가 새 분봉의 거래량이다", () => {
    const { candles } = play(minute, "1m", quote("2026-03-13T09:00:01", 101, 300));
    expect(candles.at(-1)).toMatchObject({ time: kst("2026-03-13T09:00:00"), volume: 300 });
  });

  it("일봉 거래량은 당일 누적 거래량과 같다", () => {
    const daily: LiveCandles = { candles: [candle("2026-03-12T00:00:00", 900)], baseline: null };
    const { candles } = play(
      daily, "1d",
      quote("2026-03-12T10:00:00", 101, 1000),
      quote("2026-03-13T09:00:01", 102, 30),
      quote("2026-03-13T09:00:02", 103, 70),
    );
    expect(candles.map(({ time, volume }) => [time, volume])).toEqual([
      [kst("2026-03-12T00:00:00"), 1000],
      [kst("2026-03-13T00:00:00"), 70],
    ]);
  });

  it.each([
    ["1w", "2026-03-09T00:00:00"],
    ["1w", "2026-03-10T00:00:00"], // 월요일이 휴장이라 첫 거래일로 표시된 봉
    ["1M", "2026-03-01T00:00:00"],
  ] as const)("%s 봉(%s)은 날짜가 바뀌어도 이전 거래량에 이어 더한다", (interval, time) => {
    const state: LiveCandles = {
      candles: [candle(time, 5000)],
      baseline: { time: kst("2026-03-12T15:00:00"), volume: 1000 },
    };
    const { candles } = play(
      state, interval,
      quote("2026-03-12T15:10:00", 101, 1100),
      quote("2026-03-13T09:00:01", 102, 30),
      quote("2026-03-13T09:00:02", 102, 50),
    );
    expect(candles).toHaveLength(1);
    expect(candles[0]).toMatchObject({ time: kst(time), volume: 5150 });
  });

  it("기준 거래량을 모르면 첫 시세는 기준점으로만 쓴다", () => {
    const { candles } = play(
      { ...minute, baseline: null }, "1m",
      quote("2026-03-12T10:00:20", 110, 1010),
      quote("2026-03-12T10:00:30", 110, 1015),
    );
    expect(candles[0]).toMatchObject({ close: 110, volume: 55 });
  });

  it("체결 없이 구간만 바뀌면 봉을 만들지 않는다", () => {
    expect(play(minute, "1m", quote("2026-03-12T10:01:00", 100, 1000)).candles).toBe(minute.candles);
  });

  it.each([
    ["기준점보다 늦게 도착한 과거 시세", quote("2026-03-12T10:00:05", 1, 2000)],
    ["장 시작 전 시세", quote("2026-03-13T08:59:00", 1, 2000)],
    ["장 마감 후 시세", quote("2026-03-12T15:40:00", 1, 2000)],
  ])("%s는 무시한다", (_, item) => {
    expect(applyQuote(minute, item, "1m")).toBe(minute);
  });
});

describe("mergeSnapshot", () => {
  it("스냅샷에 이미 포함된 시세는 빼고 이후 시세만 반영한다", () => {
    const result = mergeSnapshot(
      null,
      {
        candles: [candle("2026-03-12T10:00:00", 50)],
        quote: quote("2026-03-12T10:00:10", 100, 1000),
        pending: [
          quote("2026-03-12T10:00:09", 1, 980),
          quote("2026-03-12T10:00:10", 1, 990),
          quote("2026-03-12T10:00:11", 101, 1007),
        ],
      },
      "1m",
    );
    expect(result.candles).toEqual([{ ...candle("2026-03-12T10:00:00", 57), high: 101, close: 101 }]);
  });

  it("재조회하면 실시간으로 추정한 봉을 서버 값으로 바꾼다", () => {
    const server = [candle("2026-03-12T10:00:00", 60), candle("2026-03-12T10:01:00", 9, 104)];
    const result = mergeSnapshot(
      { candles: [candle("2026-03-12T10:00:00", 50), candle("2026-03-12T10:01:00", 20, 105)], baseline: null },
      { candles: server, quote: quote("2026-03-12T10:01:02", 104, 1020), pending: [] },
      "1m",
    );
    expect(result.candles).toEqual(server);
    expect(result.baseline?.volume).toBe(1020);
  });

  it("서버에 아직 없는 새 봉과 그 기준점은 유지한다", () => {
    const local: LiveCandles = {
      candles: [candle("2026-03-12T10:00:00", 50), candle("2026-03-12T10:01:00", 20)],
      baseline: { time: kst("2026-03-12T10:01:05"), volume: 1070 },
    };
    const result = mergeSnapshot(
      local,
      { candles: [candle("2026-03-12T10:00:00", 60)], quote: quote("2026-03-12T10:01:01", 100, 1060), pending: [] },
      "1m",
    );
    expect(result.candles.map(({ volume }) => volume)).toEqual([60, 20]);
    expect(result.baseline).toEqual(local.baseline);
  });
});
