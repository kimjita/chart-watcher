import type { Candle, CandleInterval } from "@stock/shared";
import { kstMidnight, kstParts } from "./market.js";

export function summarize(bars: Candle[], time = bars[0]?.time ?? 0): Candle {
  const first = bars[0];
  const last = bars[bars.length - 1];
  return {
    time, open: first?.open ?? 0, high: Math.max(...bars.map((bar) => bar.high)),
    low: Math.min(...bars.map((bar) => bar.low)), close: last?.close ?? 0,
    volume: bars.reduce((sum, bar) => sum + bar.volume, 0),
  };
}

export function aggregateBy(candles: Candle[], keyFn: (time: number) => number): Candle[] {
  const groups = new Map<number, Candle[]>();
  for (const candle of candles) {
    const key = keyFn(candle.time);
    const group = groups.get(key) ?? [];
    group.push(candle); groups.set(key, group);
  }
  return [...groups].map(([time, bars]) => summarize(bars, time));
}

/** 일봉을 일·주·월봉으로 묶는다. 주봉은 월요일, 월봉은 1일 00:00 KST에 시작한다. */
export function aggregateDaily(daily: Candle[], interval: Extract<CandleInterval, "1d" | "1w" | "1M">): Candle[] {
  if (interval === "1d") return daily;
  return aggregateBy(daily, (time) => {
    const { year, month, day, weekday } = kstParts(time);
    return interval === "1w" ? kstMidnight(year, month, day - ((weekday + 6) % 7)) : kstMidnight(year, month, 1);
  });
}
