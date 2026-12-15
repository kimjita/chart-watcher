import type { ApiError, Candle, CandleInterval, Health, Quote, Stock, StockDetail } from "@stock/shared";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

async function get<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, { signal });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as ApiError | null;
    throw new Error(body?.error.message ?? `시세 서버 오류 (${res.status})`);
  }
  return res.json() as Promise<T>;
}

export const getHealth = (signal?: AbortSignal) => get<Health>("/api/health", signal);

export const searchStocks = (query: string, signal?: AbortSignal) =>
  get<Stock[]>(`/api/stocks?${new URLSearchParams({ query })}`, signal);

export const getStockDetail = (code: string, signal?: AbortSignal) =>
  get<StockDetail>(`/api/stocks/${encodeURIComponent(code)}`, signal);

export const getQuotes = (codes: string[], signal?: AbortSignal) =>
  get<Quote[]>(`/api/quotes?${new URLSearchParams({ codes: codes.join(",") })}`, signal);

export const getCandles = (code: string, interval: CandleInterval, limit = 300, signal?: AbortSignal) =>
  get<Candle[]>(
    `/api/candles/${encodeURIComponent(code)}?${new URLSearchParams({ interval, limit: String(limit) })}`,
    signal,
  );
