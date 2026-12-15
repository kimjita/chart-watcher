import type { CandleInterval } from "@stock/shared";

const MINUTE = 60;
const DAY = 24 * 60 * MINUTE;
/** 한국은 서머타임이 없어 항상 UTC+9다. */
const KST_OFFSET = 9 * 60 * MINUTE;

const INTRADAY_SECONDS: Partial<Record<CandleInterval, number>> = {
  "1m": MINUTE,
  "5m": 5 * MINUTE,
  "30m": 30 * MINUTE,
};

export const isIntraday = (interval: CandleInterval) => interval in INTRADAY_SECONDS;

/** KST 시각을 UTC 필드(getUTC*)로 읽을 수 있게 옮긴 Date */
const kstDate = (time: number) => new Date((time + KST_OFFSET) * 1000);

const kstDayIndex = (time: number) => Math.floor((time + KST_OFFSET) / DAY);

export const isSameKstDay = (a: number, b: number) => kstDayIndex(a) === kstDayIndex(b);

/** 시각이 속한 봉의 시작 시각(epoch 초). 주봉은 월요일, 월봉은 1일 00:00 KST에 시작한다. */
export function candleStart(time: number, interval: CandleInterval): number {
  const seconds = INTRADAY_SECONDS[interval];
  // KST 오프셋(9시간)이 30분의 배수라 epoch에서 바로 잘라도 KST 경계와 같다.
  if (seconds) return Math.floor(time / seconds) * seconds;

  const day = kstDayIndex(time);
  if (interval === "1w") {
    // epoch 0일은 목요일이므로 3을 더하면 월요일이 0이 된다.
    return (day - ((((day + 3) % 7) + 7) % 7)) * DAY - KST_OFFSET;
  }
  if (interval === "1M") {
    const date = kstDate(time);
    return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1) / 1000 - KST_OFFSET;
  }
  return day * DAY - KST_OFFSET;
}

/** 정규장 시세인지 여부. 15:30:00대에 들어오는 종가 단일가 체결까지 포함한다. */
export function isRegularSession(time: number): boolean {
  const date = kstDate(time);
  const weekday = date.getUTCDay();
  const minute = date.getUTCHours() * 60 + date.getUTCMinutes();
  return weekday !== 0 && weekday !== 6 && minute >= 9 * 60 && minute <= 15 * 60 + 30;
}

/**
 * lightweight-charts는 시간대를 지원하지 않고 UTC 날짜로 눈금을 나눈다.
 * 차트에 넘길 때만 9시간을 더해 날짜·월·연 경계와 표시가 모두 KST가 되게 한다.
 */
export const toChartTime = (time: number) => time + KST_OFFSET;
export const fromChartTime = (chartTime: number) => chartTime - KST_OFFSET;

const pad = (value: number) => String(value).padStart(2, "0");

export type TickUnit = "year" | "month" | "day" | "time";

export function formatTick(time: number, unit: TickUnit): string {
  const date = kstDate(time);
  if (unit === "year") return `${date.getUTCFullYear()}년`;
  if (unit === "month") return `${date.getUTCMonth() + 1}월`;
  if (unit === "day") return `${date.getUTCDate()}일`;
  return `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
}

/** 십자선과 시세 표시줄에 쓰는 봉 시각 */
export function formatCandleTime(time: number, interval: CandleInterval): string {
  const date = kstDate(time);
  const month = `${date.getUTCFullYear()}.${pad(date.getUTCMonth() + 1)}`;
  if (interval === "1M") return month;
  const day = `${month}.${pad(date.getUTCDate())}`;
  if (interval === "1w") return `${day} 주`;
  const withWeekday = `${day} (${"일월화수목금토"[date.getUTCDay()]})`;
  return isIntraday(interval) ? `${withWeekday} ${formatTick(time, "time")}` : withWeekday;
}
