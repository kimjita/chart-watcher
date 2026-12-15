import { describe, expect, it } from "vitest";
import { hasHolidayData, isHoliday } from "./holidays.js";
import { isTradingDay, kstMidnight, kstParts, marketStatus, previousTradingDayMidnight } from "./market.js";
import { MockMarketDataProvider } from "./provider.js";
import { searchStocks, STOCKS } from "./stocks.js";

const NOON = 12 * 3600;
const provider = new MockMarketDataProvider(STOCKS, searchStocks);

/** 그 해의 평일과 거래일 수 */
function countDays(year: number) {
  let weekdays = 0;
  let tradingDays = 0;
  for (let time = kstMidnight(year, 1, 1) + NOON; kstParts(time).year === year; time += 86400) {
    if (![0, 6].includes(kstParts(time).weekday)) weekdays += 1;
    if (isTradingDay(time)) tradingDays += 1;
  }
  return { weekdays, tradingDays };
}

describe("휴장일 목록", () => {
  it.each([
    [2020, 14], [2021, 13], [2022, 14], [2023, 15], [2024, 18], [2025, 19], [2026, 17], [2027, 16],
  ])("%d년의 평일 휴장일은 %d일이다", (year, expected) => {
    // 주말이나 없는 날짜를 잘못 적으면 수가 맞지 않는다.
    const { weekdays, tradingDays } = countDays(year);
    expect(weekdays - tradingDays).toBe(expected);
  });

  it("대체공휴일과 연말 휴장일을 포함한다", () => {
    expect(isHoliday(2026, 3, 2)).toBe(true); // 삼일절(일) 대체
    expect(isHoliday(2026, 7, 17)).toBe(true); // 제헌절
    expect(isHoliday(2027, 5, 3)).toBe(true); // 노동절(토) 대체
    expect(isHoliday(2026, 12, 31)).toBe(true);
    expect(isHoliday(2026, 12, 30)).toBe(false);
  });

  it("목록에 없는 연도는 평일을 거래일로 본다", () => {
    expect(hasHolidayData(2019)).toBe(false);
    expect(isTradingDay(kstMidnight(2019, 1, 1) + NOON)).toBe(true);
  });
});

describe("휴장일의 시세", () => {
  const chuseok = kstMidnight(2026, 9, 25);

  it("개장 전이나 장중 시각에도 CLOSED다", () => {
    expect(marketStatus(chuseok + 8 * 3600)).toBe("CLOSED");
    expect(marketStatus(chuseok + 11 * 3600)).toBe("CLOSED");
  });

  it("연휴와 주말을 건너뛰어 직전 거래일을 찾는다", () => {
    expect(previousTradingDayMidnight(kstMidnight(2026, 9, 28) + NOON)).toBe(kstMidnight(2026, 9, 23));
  });

  it("휴장일에는 직전 거래일의 전체 시세를 보여 준다", () => {
    const now = chuseok + 11 * 3600;
    const minutes = provider.candles("005930", "1m", 400, now)!;
    expect(minutes).toHaveLength(390);
    expect(minutes[0].time).toBe(kstMidnight(2026, 9, 23) + 9 * 3600);
    expect(provider.detail("005930", now)!.quote.time).toBe(minutes.at(-1)!.time);
  });

  it("휴장일에는 일봉이 없고, 연휴 다음 날의 전일 종가는 연휴 전 종가다", () => {
    const now = kstMidnight(2026, 9, 28) + 10 * 3600;
    const daily = provider.candles("005930", "1d", 300, now)!;
    expect(daily).toHaveLength(300);
    expect(daily.every((candle) => isTradingDay(candle.time))).toBe(true);
    expect(daily.at(-2)!.time).toBe(kstMidnight(2026, 9, 23));
    expect(provider.detail("005930", now)!.prevClose).toBe(daily.at(-2)!.close);
  });
});
