import { describe, expect, it } from "vitest";
import { formatChange, formatMarketCap, formatRate, formatTime } from "./format";

describe("서식", () => {
  it("시가총액을 조와 억 단위로 표시한다", () => {
    expect(formatMarketCap(430_1234_0000_0000)).toBe("430조 1,234억 원");
    expect(formatMarketCap(2_0000_0000_0000)).toBe("2조 원");
    expect(formatMarketCap(9999_9999_0000)).toBe("1조 원");
    expect(formatMarketCap(532_0000_0000)).toBe("532억 원");
    expect(formatMarketCap(5000_0000)).toBe("50,000,000원");
  });

  it("등락 방향을 기호로 표시한다", () => {
    expect([1200, -1200, 0].map(formatChange)).toEqual(["▲ 1,200", "▼ 1,200", "0"]);
    expect([1.5, -1.5, 0, -0.001].map(formatRate)).toEqual(["+1.50%", "-1.50%", "0.00%", "0.00%"]);
  });

  it("시각을 KST로 표시한다", () => {
    expect(formatTime(Date.parse("2026-12-15T15:30:00Z") / 1000)).toContain("00:30:00");
  });
});
