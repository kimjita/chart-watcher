import type { Candle, CandleInterval, Quote } from "@stock/shared";
import { getCandles, getQuotes } from "@/lib/api";
import { subscribeQuotes } from "@/lib/quote-stream";
import { applyQuote, mergeSnapshot, type LiveCandles } from "./live-candles";

const CANDLE_LIMIT = 300;

interface CandleFeedOptions {
  code: string;
  interval: CandleInterval;
  /** 봉 전체가 바뀌었을 때. initial은 첫 조회 결과인지 여부 */
  onSnapshot: (candles: Candle[], initial: boolean) => void;
  /** 마지막 봉이 바뀌거나 새 봉이 추가되었을 때 */
  onUpdate: (candle: Candle) => void;
  /** 첫 조회에 실패했을 때. 이후의 재조회 실패는 기존 봉을 유지하고 넘어간다. */
  onError: (error: unknown) => void;
}

/** 종목·주기 하나의 봉을 조회하고 실시간 시세를 이어 붙인다. stop 이후에는 콜백을 부르지 않는다. */
export function startCandleFeed({ code, interval, onSnapshot, onUpdate, onError }: CandleFeedOptions) {
  const controller = new AbortController();
  const { signal } = controller;
  let state: LiveCandles | null = null;
  /** 조회 중이면 그동안 도착한 시세, 아니면 null */
  let pending: Quote[] | null = null;

  async function load() {
    if (pending || signal.aborted) return;
    const arrived: Quote[] = [];
    pending = arrived;
    try {
      // 봉과 누적 거래량을 같은 시점에 조회해야 이후 체결량을 정확히 더할 수 있다.
      const [candles, quotes] = await Promise.all([
        getCandles(code, interval, CANDLE_LIMIT, signal),
        getQuotes([code], signal).catch((): Quote[] => []),
      ]);
      if (signal.aborted) return;
      const initial = state === null;
      const quote = quotes.find((item) => item.code === code) ?? null;
      state = mergeSnapshot(state, { candles, quote, pending: arrived }, interval);
      onSnapshot(state.candles, initial);
    } catch (error) {
      if (!signal.aborted && !state) onError(error);
    } finally {
      pending = null;
    }
  }

  const unsubscribe = subscribeQuotes([code], (quote) => {
    pending?.push(quote);
    if (!state) return;
    const next = applyQuote(state, quote, interval);
    const appended = next.candles.length > state.candles.length;
    const changed = next.candles !== state.candles;
    state = next;
    const last = next.candles.at(-1);
    if (changed && last) onUpdate(last);
    // 시세만으로는 새 봉의 실제 시가나 놓친 체결을 알 수 없어, 봉이 넘어갈 때 서버 값으로 맞춘다.
    if (appended) void load();
  });
  void load();

  return {
    refresh: () => void load(),
    stop() {
      controller.abort();
      unsubscribe();
    },
  };
}
