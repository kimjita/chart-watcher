import type { Candle, Quote, StockDetail } from "@stock/shared";
import { describe, expect, it } from "vitest";
import { addLiveQuote, dailyCloses, mergeQuotes, sparklinePath, withLiveQuote } from "./quotes";

const kst = (text: string) => Date.parse(`${text}+09:00`) / 1000;
const NOON = kst("2026-12-15T12:00:00");

const quote = (price: number, time = NOON, code = "005930"): Quote => ({
  code,
  price,
  change: price - 1000,
  changeRate: (price - 1000) / 10,
  volume: 10,
  time,
});

const detail: StockDetail = {
  code: "005930",
  name: "삼성전자",
  market: "KOSPI",
  quote: quote(1000),
  prevClose: 1000,
  open: 1000,
  high: 1050,
  low: 950,
  marketCap: 1_000_000,
  upperLimit: 1300,
  lowerLimit: 700,
};

const candle = (text: string, close: number): Candle => ({
  time: kst(`${text}T00:00:00`),
  open: close,
  high: close,
  low: close,
  close,
  volume: 1,
});

describe("mergeQuotes", () => {
  it("늦게 도착한 이전 시세는 무시하고 같은 시각의 새 시세는 받는다", () => {
    const current = mergeQuotes({}, [quote(1000)]);
    expect(mergeQuotes(current, [quote(900, NOON - 1)])).toBe(current);
    expect(mergeQuotes(current, [quote(1010)])["005930"].price).toBe(1010);
  });
});

describe("실시간 상세 정보", () => {
  it("중간에 지나간 고가와 저가, 시가총액을 반영한다", () => {
    const live = [1100, 900, 1020].reduce(
      (current, price, index) => addLiveQuote(current, quote(price, NOON + index)),
      null as ReturnType<typeof addLiveQuote> | null,
    );
    expect(withLiveQuote(detail, live)).toMatchObject({
      quote: { price: 1020 },
      high: 1100,
      low: 900,
      marketCap: 1_020_000,
    });
  });

  it("상세 조회보다 오래된 시세는 덧씌우지 않는다", () => {
    expect(withLiveQuote(detail, addLiveQuote(null, quote(2000, NOON - 1)))).toBe(detail);
  });

  it("날짜가 바뀌면 전날의 고가와 저가를 섞지 않는다", () => {
    const today = addLiveQuote(null, quote(1200));
    const tomorrow = addLiveQuote(today, quote(1100, kst("2026-12-16T09:00:00")));
    expect(tomorrow).toMatchObject({ high: 1100, low: 1100 });
    expect(withLiveQuote(detail, tomorrow)).toMatchObject({ quote: { price: 1100 }, high: 1050, low: 950 });
  });
});

describe("dailyCloses", () => {
  const candles = [candle("2026-12-14", 10), candle("2026-12-15", 20)];

  it("KST 날짜를 기준으로 오늘 봉을 바꾸거나 새로 붙인다", () => {
    expect(dailyCloses(candles, quote(25, kst("2026-12-15T00:30:00")))).toEqual([10, 25]);
    expect(dailyCloses(candles, quote(30, kst("2026-12-16T09:00:00")))).toEqual([10, 20, 30]);
    expect(dailyCloses(candles, quote(5, kst("2026-12-14T15:30:00")))).toEqual([10, 20]);
    expect(dailyCloses(candles)).toEqual([10, 20]);
    expect(dailyCloses([], quote(5))).toEqual([]);
  });
});

describe("sparklinePath", () => {
  it("높은 값을 위에 그린다", () => {
    expect(sparklinePath([1, 3, 2], 24, 14)).toBe("M2.0 12.0L12.0 2.0L22.0 7.0");
  });

  it("값이 모두 같으면 가운데에 그리고, 점이 부족하면 그리지 않는다", () => {
    expect(sparklinePath([5, 5], 24, 14)).toBe("M2.0 7.0L22.0 7.0");
    expect(sparklinePath([5], 24, 14)).toBe("");
  });
});
