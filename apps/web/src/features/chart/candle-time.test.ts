import { describe, expect, it } from "vitest";
import { candleStart, formatCandleTime, formatTick, fromChartTime, isRegularSession, isSameKstDay, toChartTime } from "./candle-time";

const kst = (text: string) => Date.parse(`${text}+09:00`) / 1000;

describe("candleStart", () => {
  it.each([
    ["1m", "2026-03-12T09:00:59", "2026-03-12T09:00:00"],
    ["1m", "2026-03-12T09:01:00", "2026-03-12T09:01:00"],
    ["5m", "2026-03-12T09:04:59", "2026-03-12T09:00:00"],
    ["5m", "2026-03-12T09:05:00", "2026-03-12T09:05:00"],
    ["30m", "2026-03-12T09:29:59", "2026-03-12T09:00:00"],
    ["30m", "2026-03-12T15:30:00", "2026-03-12T15:30:00"],
    // 09:00 KST는 00:00 UTC다. 그 전 시각은 UTC로 전날이지만 같은 KST 날짜여야 한다.
    ["1d", "2026-03-12T00:00:00", "2026-03-12T00:00:00"],
    ["1d", "2026-03-12T08:59:59", "2026-03-12T00:00:00"],
    ["1d", "2026-03-12T23:59:59", "2026-03-12T00:00:00"],
    // 2026-03-09는 월요일이다.
    ["1w", "2026-03-09T00:00:00", "2026-03-09T00:00:00"],
    ["1w", "2026-03-12T10:00:00", "2026-03-09T00:00:00"],
    ["1w", "2026-03-15T23:59:59", "2026-03-09T00:00:00"],
    ["1w", "2026-01-02T10:00:00", "2025-12-29T00:00:00"],
    ["1M", "2026-03-01T00:00:00", "2026-03-01T00:00:00"],
    ["1M", "2026-02-28T23:59:59", "2026-02-01T00:00:00"],
    ["1M", "2026-01-01T05:00:00", "2026-01-01T00:00:00"],
  ] as const)("%s 봉에서 %s는 %s에 시작한다", (interval, time, expected) => {
    expect(candleStart(kst(time), interval)).toBe(kst(expected));
  });
});

it("KST 자정을 기준으로 같은 날인지 판단한다", () => {
  expect(isSameKstDay(kst("2026-03-12T00:00:00"), kst("2026-03-12T23:59:59"))).toBe(true);
  expect(isSameKstDay(kst("2026-03-12T23:59:59"), kst("2026-03-13T00:00:00"))).toBe(false);
});

it.each([
  ["2026-03-12T08:59:59", false],
  ["2026-03-12T09:00:00", true],
  ["2026-03-12T15:30:59", true],
  ["2026-03-12T15:31:00", false],
  ["2026-03-14T10:00:00", false],
])("정규장 여부: %s -> %s", (time, expected) => {
  expect(isRegularSession(kst(time))).toBe(expected);
});

it("차트 시각은 UTC 필드가 KST 달력과 같아지고 되돌릴 수 있다", () => {
  const time = kst("2026-03-01T00:00:00");
  expect(new Date(toChartTime(time) * 1000).toISOString()).toBe("2026-03-01T00:00:00.000Z");
  expect(fromChartTime(toChartTime(time))).toBe(time);
});

it("시각을 KST로 표시한다", () => {
  const time = kst("2026-03-12T09:05:00");
  expect(formatCandleTime(time, "5m")).toBe("2026.03.12 (목) 09:05");
  expect(formatCandleTime(time, "1d")).toBe("2026.03.12 (목)");
  expect(formatCandleTime(kst("2026-03-09T00:00:00"), "1w")).toBe("2026.03.09 주");
  expect(formatCandleTime(kst("2026-03-01T00:00:00"), "1M")).toBe("2026.03");
  expect((["year", "month", "day", "time"] as const).map((unit) => formatTick(time, unit))).toEqual([
    "2026년",
    "3월",
    "12일",
    "09:05",
  ]);
});
