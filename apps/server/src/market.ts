import type { MarketStatus } from "@stock/shared";
import { isHoliday } from "./holidays.js";

const KST_OFFSET_SECONDS = 9 * 60 * 60;
const DAY_SECONDS = 24 * 60 * 60;

export function kstParts(epochSeconds: number): { year: number; month: number; day: number; hour: number; minute: number; weekday: number } {
  const date = new Date((epochSeconds + KST_OFFSET_SECONDS) * 1000);
  return {
    year: date.getUTCFullYear(), month: date.getUTCMonth() + 1, day: date.getUTCDate(),
    hour: date.getUTCHours(), minute: date.getUTCMinutes(), weekday: date.getUTCDay(),
  };
}

/** 해당 KST 날짜 00:00의 Unix 초. */
export function kstMidnight(year: number, month: number, day: number): number {
  return Math.floor(Date.UTC(year, month - 1, day) / 1000) - KST_OFFSET_SECONDS;
}

export function marketStatus(epochSeconds = Date.now() / 1000): MarketStatus {
  const { hour, minute } = kstParts(epochSeconds);
  if (!isTradingDay(epochSeconds)) return "CLOSED";
  const minuteOfDay = hour * 60 + minute;
  if (minuteOfDay < 9 * 60) return "PRE";
  if (minuteOfDay < 15 * 60 + 30) return "OPEN";
  return "CLOSED";
}

/** 주말과 휴장일이 아닌 날인지 여부 */
export function isTradingDay(epochSeconds: number): boolean {
  const { year, month, day, weekday } = kstParts(epochSeconds);
  return weekday !== 0 && weekday !== 6 && !isHoliday(year, month, day);
}

export function previousTradingDayMidnight(epochSeconds: number): number {
  let midnight = kstMidnight(...(() => {
    const { year, month, day } = kstParts(epochSeconds);
    return [year, month, day] as [number, number, number];
  })());
  do midnight -= DAY_SECONDS; while (!isTradingDay(midnight + 12 * 60 * 60));
  return midnight;
}

export function tickSize(price: number): number {
  if (price < 2_000) return 1;
  if (price < 5_000) return 5;
  if (price < 20_000) return 10;
  if (price < 50_000) return 50;
  if (price < 200_000) return 100;
  if (price < 500_000) return 500;
  return 1_000;
}

export function alignPrice(price: number, reference: number): number {
  const tick = tickSize(reference);
  return Math.max(tick, Math.round(price / tick) * tick);
}

/** 기준가에서 percent(±30)만큼 움직인 한도. 한도를 넘지 않도록 기준가 쪽 호가로 맞춘다. */
export function priceLimit(price: number, percent: number): number {
  const raw = (price * (100 + percent)) / 100;
  const tick = tickSize(raw);
  return (percent > 0 ? Math.floor(raw / tick) : Math.ceil(raw / tick)) * tick;
}
