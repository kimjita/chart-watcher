import type { Candle, Quote, StockDetail } from "@stock/shared";

const DAY = 86_400;
const KST_OFFSET = 9 * 3_600;

/** 1970-01-01부터 센 KST 날짜 번호 */
export const kstDay = (time: number) => Math.floor((time + KST_OFFSET) / DAY);

export type QuoteMap = Readonly<Record<string, Quote>>;

/** REST 응답과 실시간 시세가 뒤섞여 도착해도 종목마다 가장 최근 시세만 남긴다. */
export function mergeQuotes(current: QuoteMap, incoming: Quote[]): QuoteMap {
  const fresh = incoming.filter((quote) => !(current[quote.code]?.time > quote.time));
  if (fresh.length === 0) return current;
  return { ...current, ...Object.fromEntries(fresh.map((quote) => [quote.code, quote])) };
}

/** 실시간으로 받은 마지막 시세와, 그날 받은 시세들의 고가·저가 */
export interface LiveQuote {
  quote: Quote;
  high: number;
  low: number;
}

export function addLiveQuote(live: LiveQuote | null, quote: Quote): LiveQuote {
  if (live && quote.time < live.quote.time) return live;
  if (!live || kstDay(live.quote.time) !== kstDay(quote.time)) {
    return { quote, high: quote.price, low: quote.price };
  }
  return { quote, high: Math.max(live.high, quote.price), low: Math.min(live.low, quote.price) };
}

/** 조회한 상세 정보에 실시간 시세를 덧씌운다. */
export function withLiveQuote(detail: StockDetail, live: LiveQuote | null): StockDetail {
  if (!live || live.quote.time < detail.quote.time) return detail;
  const { quote } = live;
  // 시가총액은 주가에 비례한다.
  const marketCap = detail.quote.price > 0 ? (detail.marketCap * quote.price) / detail.quote.price : detail.marketCap;
  const next = { ...detail, quote, marketCap };
  // 날짜가 바뀌었으면 시가·고가·저가는 다음 상세 조회 때 갱신한다.
  if (kstDay(quote.time) !== kstDay(detail.quote.time)) return next;
  return { ...next, high: Math.max(detail.high, live.high), low: Math.min(detail.low, live.low) };
}

/** 일봉 종가 목록. 오늘 봉은 현재가로 바꾸고, 아직 없으면 뒤에 붙인다. */
export function dailyCloses(candles: Candle[], quote?: Quote): number[] {
  const closes = candles.map((candle) => candle.close);
  const last = candles.at(-1);
  if (!quote || !last) return closes;
  const gap = kstDay(quote.time) - kstDay(last.time);
  if (gap < 0) return closes;
  return gap === 0 ? [...closes.slice(0, -1), quote.price] : [...closes, quote.price];
}

/** 값 목록을 SVG path로 바꾼다. 선 두께가 잘리지 않도록 padding만큼 안쪽에 그린다. */
export function sparklinePath(values: number[], width: number, height: number, padding = 2): string {
  if (values.length < 2) return "";
  const min = Math.min(...values);
  const range = Math.max(...values) - min;
  const stepX = (width - padding * 2) / (values.length - 1);
  return values
    .map((value, index) => {
      const ratio = range === 0 ? 0.5 : (value - min) / range;
      const x = padding + index * stepX;
      const y = height - padding - ratio * (height - padding * 2);
      return `${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join("");
}
