import type { Candle, CandleInterval, Quote } from "@stock/shared";
import { candleStart, isRegularSession, isSameKstDay } from "./candle-time";

/** 봉에 이미 반영된 누적 거래량의 기준점 */
type Baseline = Pick<Quote, "time" | "volume">;

export interface LiveCandles {
  candles: Candle[];
  baseline: Baseline | null;
}

/** 기준점 이후 새로 체결된 거래량. 날짜가 바뀌면 누적이 0에서 다시 시작한다. */
function tradedSince(baseline: Baseline | null, quote: Quote): number {
  if (!baseline) return 0;
  if (!isSameKstDay(baseline.time, quote.time)) return quote.volume;
  return Math.max(0, quote.volume - baseline.volume);
}

/** 시세 하나를 마지막 봉에 반영하거나 새 봉을 만든다. 반영할 것이 없으면 state를 그대로 돌려준다. */
export function applyQuote(state: LiveCandles, quote: Quote, interval: CandleInterval): LiveCandles {
  const { candles, baseline } = state;
  const last = candles.at(-1);
  // 장전·장후 시세로 정규장 봉이 바뀌지 않게 한다.
  if (!last || !isRegularSession(quote.time)) return state;
  if (baseline && quote.time < baseline.time) return state;

  const start = candleStart(quote.time, interval);
  // 서버가 주·월봉 시각으로 첫 거래일을 주더라도 같은 봉으로 보도록 구간끼리 비교한다.
  const lastStart = candleStart(last.time, interval);
  if (start < lastStart) return state;

  const traded = tradedSince(baseline, quote);
  const nextBaseline = { time: quote.time, volume: quote.volume };
  const { price } = quote;

  if (start === lastStart) {
    const updated: Candle = {
      ...last,
      high: Math.max(last.high, price),
      low: Math.min(last.low, price),
      close: price,
      // 일봉의 거래량은 당일 누적과 같은 값이라 차이를 더하지 않고 그대로 쓴다.
      volume: interval === "1d" ? quote.volume : last.volume + traded,
    };
    return { candles: [...candles.slice(0, -1), updated], baseline: nextBaseline };
  }

  // 체결이 확인되지 않은 구간에는 봉을 만들지 않는다.
  const volume = interval === "1d" ? quote.volume : traded;
  if (volume === 0) return { candles, baseline: nextBaseline };
  const created: Candle = { time: start, open: price, high: price, low: price, close: price, volume };
  return { candles: [...candles, created], baseline: nextBaseline };
}

export interface Snapshot {
  candles: Candle[];
  /** 봉과 같은 시점에 조회한 시세. 조회에 실패했으면 null */
  quote: Quote | null;
  /** 조회하는 동안 도착한 실시간 시세 */
  pending: Quote[];
}

/** REST로 받은 봉을 기준으로 삼고, 그보다 새로운 실시간 내용만 이어 붙인다. */
export function mergeSnapshot(
  local: LiveCandles | null,
  { candles, quote, pending }: Snapshot,
  interval: CandleInterval,
): LiveCandles {
  const serverLast = candles.at(-1);
  const newer = (local?.candles ?? []).filter(
    (candle) => !serverLast || candleStart(candle.time, interval) > candleStart(serverLast.time, interval),
  );
  // 서버에 아직 없는 봉은 실시간으로 만든 것을 유지한다. pending도 이미 반영되어 있다.
  if (local && newer.length > 0) return { candles: [...candles, ...newer], baseline: local.baseline };

  const baseline = quote ?? local?.baseline ?? null;
  return pending
    .filter(
      (item) =>
        !baseline ||
        (item.time >= baseline.time &&
          (!isSameKstDay(item.time, baseline.time) || item.volume >= baseline.volume)),
    )
    .reduce<LiveCandles>((state, item) => applyQuote(state, item, interval), { candles, baseline });
}
