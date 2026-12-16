import type { Candle, CandleInterval, Quote } from "@stock/shared";
import { getCandles, getQuotes } from "@/lib/api";
import { subscribeQuotes } from "@/lib/quote-stream";
import { applyQuote, mergeSnapshot, type LiveCandles } from "./live-candles";

/**
 * 서버가 허용하는 최대 개수. RSI처럼 이전 값이 이어지는 지표는 봉이 많을수록 정확하고,
 * 오래 거래가 정지된 종목도 정지 전 가격이 들어와야 계산할 수 있다.
 */
const CANDLE_LIMIT = 1000;
/** 조회에 실패하면 간격을 두 배씩 늘려 가며 다시 시도한다. */
const RETRY_MS = 5_000;
const MAX_RETRY_MS = 60_000;

interface CandleFeedOptions {
  code: string;
  interval: CandleInterval;
  /** 봉 전체가 바뀌었을 때. initial은 첫 조회 결과인지 여부 */
  onSnapshot: (candles: Candle[], initial: boolean) => void;
  /** 마지막 봉이 바뀌거나 새 봉이 추가되었을 때 */
  onUpdate: (candle: Candle) => void;
  /** 보여 줄 봉이 없는데 조회에 실패했을 때. 봉이 있으면 그대로 유지한다. 어느 쪽이든 자동으로 다시 시도한다. */
  onError: (error: unknown) => void;
}

/** 종목·주기 하나의 봉을 조회하고 실시간 시세를 이어 붙인다. stop 이후에는 콜백을 부르지 않는다. */
export function startCandleFeed({ code, interval, onSnapshot, onUpdate, onError }: CandleFeedOptions) {
  const controller = new AbortController();
  const { signal } = controller;
  let state: LiveCandles | null = null;
  /** 조회 중이면 그동안 도착한 시세, 아니면 null */
  let pending: Quote[] | null = null;
  /** 조회 중에 들어온 재조회 요청. 진행 중인 응답에는 그 뒤의 변화가 없을 수 있어 끝나면 다시 조회한다. */
  let queued = false;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryMs = RETRY_MS;

  async function load() {
    if (signal.aborted) return;
    if (pending) {
      queued = true;
      return;
    }
    clearTimeout(retryTimer);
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
      retryMs = RETRY_MS;
      onSnapshot(state.candles, initial);
    } catch (error) {
      if (signal.aborted) return;
      if (!state) onError(error);
      retryTimer = setTimeout(refresh, retryMs);
      retryMs = Math.min(retryMs * 2, MAX_RETRY_MS);
    } finally {
      pending = null;
    }
    if (queued) {
      queued = false;
      refresh();
    }
  }
  const refresh = () => void load();

  function handleQuote(quote: Quote) {
    pending?.push(quote);
    if (!state) return;
    const next = applyQuote(state, quote, interval);
    const appended = next.candles.length > state.candles.length;
    const changed = next.candles !== state.candles;
    state = next;
    const last = next.candles.at(-1);
    if (changed && last) onUpdate(last);
    // 시세만으로는 새 봉의 실제 시가나 놓친 체결을 알 수 없어, 봉이 넘어갈 때 서버 값으로 맞춘다.
    if (appended) refresh();
  }

  const unsubscribe = subscribeQuotes([code], handleQuote, refresh);
  refresh();

  return {
    refresh,
    stop() {
      controller.abort();
      clearTimeout(retryTimer);
      unsubscribe();
    },
  };
}
