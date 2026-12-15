import type { Candle, CandleInterval, Quote, Stock, StockDetail } from "@stock/shared";
import { alignPrice, isWeekday, kstMidnight, kstParts, priceLimit, previousWeekdayMidnight, tickSize } from "./market.js";
import { SHARES_OUTSTANDING } from "./stocks.js";

export interface MarketDataProvider {
  readonly source: "mock" | "kis";
  search(query: string): Stock[];
  detail(code: string, now?: number): StockDetail | undefined;
  quotes(codes: string[], now?: number): Quote[];
  candles(code: string, interval: CandleInterval, limit: number, now?: number): Candle[] | undefined;
}

function hash(text: string): number {
  let value = 2166136261;
  for (const char of text) value = Math.imul(value ^ char.charCodeAt(0), 16777619);
  return value >>> 0;
}
function random(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value += 0x6d2b79f5;
    let t = value;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BASE_PRICES: Record<string, number> = {
  "005930": 71000, "000660": 190000, "373220": 390000, "207940": 820000, "005380": 245000, "000270": 118000,
  "051910": 360000, "006400": 330000, "035420": 205000, "035720": 51000, "005490": 285000, "105560": 82000,
  "055550": 44000, "003670": 240000, "068270": 180000, "012330": 230000, "028260": 145000, "066570": 102000,
  "000810": 340000, "034730": 165000, "028300": 72000, "005290": 38000, "086900": 150000, "196170": 210000,
  "263750": 43000, "293490": 26000, "247540": 195000, "086520": 92000, "041510": 98000, "035900": 72000,
  "357780": 260000, "058470": 205000, "112040": 46000, "039200": 28000, "095340": 76000, "214150": 52000,
};

const dailyCloseCache = new Map<string, number>();
const dailyCloseProgress = new Map<string, { day: number; close: number }>();
const dailyCandleCache = new Map<string, Candle>();
// 1000개월 요청을 충분히 감당하도록 1900년부터 일별 기준 종가를 만든다.
const HISTORY_ORIGIN = kstMidnight(1900, 1, 1);

function dailyClose(stock: Stock, dayMidnight: number): number {
  const key = `${stock.code}:${dayMidnight}`;
  const cached = dailyCloseCache.get(key);
  if (cached !== undefined) return cached;
  const base = BASE_PRICES[stock.code] ?? 50000;
  const progress = dailyCloseProgress.get(stock.code);
  let day = progress ? progress.day + 86400 : HISTORY_ORIGIN;
  let close = progress?.close ?? alignPrice(base, base);
  if (progress && dayMidnight < progress.day) {
    day = HISTORY_ORIGIN;
    close = alignPrice(base, base);
  }
  for (; day <= dayMidnight; day += 86400) {
    if (!isWeekday(day + 12 * 3600)) continue;
    const cacheKey = `${stock.code}:${day}`;
    const prior = dailyCloseCache.get(cacheKey);
    if (prior !== undefined) { close = prior; continue; }
    const rng = random(hash(`${stock.code}:${day}:day`));
    close = alignPrice(Math.max(close * 0.7, Math.min(close * 1.3, close * (0.992 + rng() * 0.016))), close);
    dailyCloseCache.set(cacheKey, close);
  }
  if (!progress || dayMidnight >= progress.day) dailyCloseProgress.set(stock.code, { day: dayMidnight, close });
  return dailyCloseCache.get(key) ?? (dayMidnight < HISTORY_ORIGIN ? alignPrice(base, base) : close);
}

function previousClose(stock: Stock, dayMidnight: number): number {
  let prior = dayMidnight - 86400;
  while (!isWeekday(prior + 12 * 3600)) prior -= 86400;
  return dailyClose(stock, prior);
}

function minuteCandles(stock: Stock, dayMidnight: number, prevClose: number, count: number, now: number): Candle[] {
  const rng = random(hash(`${stock.code}:${dayMidnight}:minutes`));
  const bars: Candle[] = [];
  let close = alignPrice(prevClose * (0.994 + rng() * 0.012), prevClose);
  const start = dayMidnight + 9 * 3600;
  for (let i = 0; i < count; i++) {
    const open = close;
    const drift = (rng() - 0.49) * Math.max(1, prevClose * 0.0007);
    close = alignPrice(Math.max(prevClose * 0.7, Math.min(prevClose * 1.3, open + drift)), prevClose);
    const high = Math.max(open, close, alignPrice(Math.max(open, close) + rng() * prevClose * 0.00035, prevClose));
    const low = Math.min(open, close, alignPrice(Math.min(open, close) - rng() * prevClose * 0.00035, prevClose));
    const volume = Math.floor(200 + rng() * (stock.market === "KOSPI" ? 18000 : 8000));
    bars.push({ time: start + i * 60, open, high, low, close, volume });
  }
  // 마감 후에도 확인용 가격은 초 단위로 움직인다. 마지막 정규장 봉 안에 반영한다.
  if (bars.length) {
    const last = bars[bars.length - 1];
    const pulse = Math.sin(now * 0.83 + hash(stock.code)) * tickSize(last.close) * 2;
    last.close = alignPrice(Math.max(prevClose * 0.7, Math.min(prevClose * 1.3, last.close + pulse)), prevClose);
    last.high = Math.max(last.high, last.close);
    last.low = Math.min(last.low, last.close);
  }
  return bars;
}

function summarize(bars: Candle[], time = bars[0]?.time ?? 0): Candle {
  const first = bars[0];
  const last = bars[bars.length - 1];
  return {
    time, open: first?.open ?? 0, high: Math.max(...bars.map((bar) => bar.high)),
    low: Math.min(...bars.map((bar) => bar.low)), close: last?.close ?? 0,
    volume: bars.reduce((sum, bar) => sum + bar.volume, 0),
  };
}

function tradingDayMidnight(now: number): number {
  const { year, month, day, hour, minute, weekday } = kstParts(now);
  const today = kstMidnight(year, month, day);
  const active = weekday !== 0 && weekday !== 6 && hour * 60 + minute >= 9 * 60;
  return active ? today : previousWeekdayMidnight(today + 12 * 3600);
}

function historicalDailyCandle(stock: Stock, midnight: number): Candle {
  const key = `${stock.code}:${midnight}`;
  const cached = dailyCandleCache.get(key);
  if (cached) return cached;
  const rng = random(hash(`${stock.code}:${midnight}:day`));
  const open = previousClose(stock, midnight);
  const close = dailyClose(stock, midnight);
  const range = Math.max(tickSize(open), open * (0.003 + rng() * 0.012));
  const candle = {
    time: midnight, open,
    high: alignPrice(Math.max(open, close) + rng() * range, open),
    low: alignPrice(Math.max(tickSize(open), Math.min(open, close) - rng() * range), open),
    close, volume: Math.floor(100_000 + rng() * 8_000_000),
  };
  dailyCandleCache.set(key, candle);
  return candle;
}

function dailyHistory(stock: Stock, throughMidnight: number, todayBar: Candle, count: number): Candle[] {
  const days: number[] = [];
  for (let midnight = throughMidnight; days.length < count; midnight -= 86400) {
    if (isWeekday(midnight + 12 * 3600)) days.push(midnight);
  }
  days.reverse();
  const candles = days.map((midnight) => historicalDailyCandle(stock, midnight));
  if (candles.length && candles[candles.length - 1].time === todayBar.time) candles[candles.length - 1] = todayBar;
  return candles;
}

function aggregateBy(candles: Candle[], keyFn: (time: number) => number): Candle[] {
  const groups = new Map<number, Candle[]>();
  for (const candle of candles) {
    const key = keyFn(candle.time);
    const group = groups.get(key) ?? [];
    group.push(candle); groups.set(key, group);
  }
  return [...groups].map(([time, bars]) => summarize(bars, time));
}

export class MockMarketDataProvider implements MarketDataProvider {
  readonly source = "mock" as const;
  constructor(private readonly stocks: Stock[], private readonly lookup: (query: string) => Stock[]) {}
  search(query: string): Stock[] { return this.lookup(query); }

  private snapshot(stock: Stock, now: number) {
    const day = tradingDayMidnight(now);
    const { hour, minute, weekday } = kstParts(now);
    const count = weekday !== 0 && weekday !== 6 && hour * 60 + minute >= 9 * 60 && hour * 60 + minute < 15 * 60 + 30
      ? Math.min(390, Math.max(1, hour * 60 + minute - 9 * 60 + 1)) : 390;
    // previousClose가 이미 직전 평일 세션을 찾으므로 현재 세션 날짜를 그대로 전달한다.
    const prevClose = previousClose(stock, day);
    const minutes = minuteCandles(stock, day, prevClose, count, now);
    const today = summarize(minutes, day);
    const quote: Quote = {
      code: stock.code, price: today.close, change: today.close - prevClose,
      changeRate: Number((((today.close - prevClose) / prevClose) * 100).toFixed(2)),
      volume: today.volume, time: minutes[minutes.length - 1].time,
    };
    const lowerLimit = priceLimit(prevClose, -0.3);
    const upperLimit = priceLimit(prevClose, 0.3);
    // 생성 가격을 거래 한도 안으로 보정한다.
    quote.price = Math.max(lowerLimit, Math.min(upperLimit, quote.price));
    quote.change = quote.price - prevClose;
    quote.changeRate = Number(((quote.change / prevClose) * 100).toFixed(2));
    return { day, prevClose, minutes, today, quote, lowerLimit, upperLimit };
  }

  detail(code: string, now = Date.now() / 1000): StockDetail | undefined {
    const stock = this.stocks.find((candidate) => candidate.code === code);
    if (!stock) return undefined;
    const data = this.snapshot(stock, now);
    return {
      ...stock, quote: data.quote, prevClose: data.prevClose, open: data.today.open,
      high: data.today.high, low: data.today.low,
      marketCap: data.quote.price * (SHARES_OUTSTANDING[stock.code] ?? 1_000_000),
      upperLimit: data.upperLimit, lowerLimit: data.lowerLimit,
    };
  }

  quotes(codes: string[], now = Date.now() / 1000): Quote[] {
    return codes.flatMap((code) => {
      const stock = this.stocks.find((candidate) => candidate.code === code);
      return stock ? [this.snapshot(stock, now).quote] : [];
    });
  }

  candles(code: string, interval: CandleInterval, limit: number, now = Date.now() / 1000): Candle[] | undefined {
    const stock = this.stocks.find((candidate) => candidate.code === code);
    if (!stock) return undefined;
    const data = this.snapshot(stock, now);
    let result: Candle[];
    if (interval === "1m") result = data.minutes;
    else if (interval === "5m" || interval === "30m") {
      const size = interval === "5m" ? 5 : 30;
      result = aggregateBy(data.minutes, (time) => time - ((time - data.day - 9 * 3600) % (size * 60)));
    } else {
      const historyCount = interval === "1d" ? limit : interval === "1w" ? limit * 5 + 7 : limit * 23 + 31;
      const daily = dailyHistory(stock, data.day, data.today, historyCount);
      if (interval === "1d") result = daily;
      else if (interval === "1w") result = aggregateBy(daily, (time) => {
        const d = new Date((time + 9 * 3600) * 1000);
        const offset = (d.getUTCDay() + 6) % 7;
        return kstMidnight(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate() - offset);
      });
      else result = aggregateBy(daily, (time) => {
        const d = new Date((time + 9 * 3600) * 1000);
        return kstMidnight(d.getUTCFullYear(), d.getUTCMonth() + 1, 1);
      });
    }
    return result.slice(-limit);
  }
}
