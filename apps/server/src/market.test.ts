import { describe, expect, it } from "vitest";
import { marketStatus, kstMidnight, kstParts, priceLimit } from "./market.js";
import { MockMarketDataProvider } from "./provider.js";
import { searchStocks, SHARES_OUTSTANDING, STOCKS } from "./stocks.js";

const provider = new MockMarketDataProvider(STOCKS, searchStocks);

describe("종목 검색", () => {
  it("이름, 코드, 한글 초성으로 검색하고 최대 20개를 돌려준다", () => {
    expect(searchStocks("삼성").map((stock) => stock.code)).toContain("005930");
    expect(searchStocks("000660")[0]?.name).toBe("SK하이닉스");
    expect(searchStocks("ㅅㅅㅈㅈ")[0]?.code).toBe("005930");
    expect(searchStocks("0")).toHaveLength(20);
    expect(searchStocks("")).toEqual([]);
  });
});

describe("장 상태 및 봉 집계", () => {
  it("KST 개장 전, 정규장, 마감, 주말을 구분한다", () => {
    const date = kstMidnight(2026, 12, 14);
    expect(marketStatus(date + 8 * 3600 + 59 * 60)).toBe("PRE");
    expect(marketStatus(date + 9 * 3600)).toBe("OPEN");
    expect(marketStatus(date + 15 * 3600 + 30 * 60)).toBe("CLOSED");
    expect(marketStatus(kstMidnight(2026, 12, 13) + 12 * 3600)).toBe("CLOSED");
    expect(kstParts(date + 9 * 3600).hour).toBe(9);
  });

  it("1분 봉에서 5분·30분·일·주·월봉을 일관되게 집계한다", () => {
    const day = kstMidnight(2026, 12, 14);
    const detail = provider.detail("005930", day + 15 * 3600 + 45 * 60)!;
    const minute = provider.candles("005930", "1m", 390, day + 15 * 3600 + 45 * 60)!;
    const five = provider.candles("005930", "5m", 100, day + 15 * 3600 + 45 * 60)!;
    const thirty = provider.candles("005930", "30m", 100, day + 15 * 3600 + 45 * 60)!;
    const daily = provider.candles("005930", "1d", 400, day + 15 * 3600 + 45 * 60)!;
    const weekly = provider.candles("005930", "1w", 100, day + 15 * 3600 + 45 * 60)!;
    const monthly = provider.candles("005930", "1M", 30, day + 15 * 3600 + 45 * 60)!;
    const last = minute.at(-1)!;
    expect(detail.quote.time).toBe(last.time);
    expect(detail.quote.price).toBe(last.close);
    expect(minute.reduce((sum, candle) => sum + candle.volume, 0)).toBe(detail.quote.volume);
    expect(five.at(-1)?.close).toBe(last.close);
    expect(thirty.at(-1)?.close).toBe(last.close);
    expect(daily.at(-1)?.close).toBe(detail.quote.price);
    expect(daily.at(-2)?.close).toBe(detail.prevClose);
    expect(weekly.at(-1)?.close).toBe(detail.quote.price);
    expect(monthly.at(-1)?.close).toBe(detail.quote.price);
    expect(minute.every((candle) => candle.time >= day + 9 * 3600 && candle.time < day + 15 * 3600 + 30 * 60)).toBe(true);
    expect(minute.every((candle) => candle.low <= candle.open && candle.low <= candle.close && candle.high >= candle.open && candle.high >= candle.close)).toBe(true);
    expect(detail.quote.price).toBeGreaterThanOrEqual(detail.lowerLimit);
    expect(detail.quote.price).toBeLessThanOrEqual(detail.upperLimit);
    expect(detail.lowerLimit).toBe(priceLimit(detail.prevClose, -0.3));
  });

  it("종목별 가상 시세는 재현 가능하고 주말에도 최근 거래일을 사용한다", () => {
    const weekend = kstMidnight(2026, 12, 13) + 12 * 3600;
    const first = provider.detail("005930", weekend)!;
    const again = provider.detail("005930", weekend)!;
    expect(first.quote).toEqual(again.quote);
    expect(kstParts(first.quote.time).weekday).not.toBe(0);
    expect(kstParts(first.quote.time).weekday).not.toBe(6);
  });

  it("모든 종목의 직전 종가와 현재 OHLC·거래량이 각 시각의 일봉과 일치한다", () => {
    const monday = kstMidnight(2026, 12, 14);
    const moments = [
      monday + 8 * 3600 + 30 * 60, // 월요일 개장 전
      monday + 11 * 3600 + 30 * 60, // 월요일 장중
      monday + 16 * 3600, // 월요일 장 마감 후
      kstMidnight(2026, 12, 13) + 12 * 3600, // 일요일
    ];
    for (const stock of STOCKS) {
      for (const now of moments) {
        const detail = provider.detail(stock.code, now)!;
        const daily = provider.candles(stock.code, "1d", 5, now)!;
        const latest = daily.at(-1)!;
        const previous = daily.at(-2)!;
        expect(detail.prevClose, `${stock.code} ${now} 직전 종가`).toBe(previous.close);
        expect(detail.quote.price, `${stock.code} ${now} 현재가`).toBe(latest.close);
        expect(detail.open, `${stock.code} ${now} 시가`).toBe(latest.open);
        expect(detail.high, `${stock.code} ${now} 고가`).toBe(latest.high);
        expect(detail.low, `${stock.code} ${now} 저가`).toBe(latest.low);
        expect(detail.quote.volume, `${stock.code} ${now} 누적 거래량`).toBe(latest.volume);
        expect(detail.marketCap).toBe(detail.quote.price * SHARES_OUTSTANDING[stock.code]);
      }
    }
  });

  it("요청한 수만큼 일·주·월봉 이력을 제공한다", () => {
    const mondayClose = kstMidnight(2026, 12, 14) + 16 * 3600;
    expect(provider.candles("005930", "1d", 300, mondayClose)).toHaveLength(300);
    expect(provider.candles("005930", "1w", 200, mondayClose)).toHaveLength(200);
    expect(provider.candles("005930", "1M", 60, mondayClose)).toHaveLength(60);
  });
});
