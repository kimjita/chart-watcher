import type { ApiError, Candle, CandleInterval, Health, Quote, Stock, StockDetail } from "@stock/shared";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

/** 서버가 제공처를 기다리는 시간(20초)보다 길어야 서버가 알려 주는 원인을 화면에 보여 줄 수 있다. */
const TIMEOUT_MS = 30_000;
/** 서버가 시세 요청 하나에 받는 종목 수 */
const MAX_QUOTE_CODES = 100;

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const res = await fetch(`${API_URL}${path}`, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as ApiError | null;
      throw new Error(body?.error.message ?? `시세 서버 오류 (${res.status})`);
    }
    return (await res.json()) as T;
  } catch (error) {
    if (timeout.aborted && !signal?.aborted) throw new Error("시세 서버가 응답하지 않습니다.");
    throw error;
  }
}

export const getHealth = (signal?: AbortSignal) => get<Health>("/api/health", signal);

export const searchStocks = (query: string, signal?: AbortSignal) =>
  get<Stock[]>(`/api/stocks?${new URLSearchParams({ query })}`, signal);

export const getStockDetail = (code: string, signal?: AbortSignal) =>
  get<StockDetail>(`/api/stocks/${encodeURIComponent(code)}`, signal);

export async function getQuotes(codes: string[], signal?: AbortSignal): Promise<Quote[]> {
  const requests: Promise<Quote[]>[] = [];
  for (let start = 0; start < codes.length; start += MAX_QUOTE_CODES) {
    const chunk = codes.slice(start, start + MAX_QUOTE_CODES).join(",");
    requests.push(get(`/api/quotes?${new URLSearchParams({ codes: chunk })}`, signal));
  }
  return (await Promise.all(requests)).flat();
}

export const getCandles = (code: string, interval: CandleInterval, limit = 300, signal?: AbortSignal) =>
  get<Candle[]>(
    `/api/candles/${encodeURIComponent(code)}?${new URLSearchParams({ interval, limit: String(limit) })}`,
    signal,
  );
