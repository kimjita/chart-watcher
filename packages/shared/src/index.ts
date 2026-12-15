/**
 * 웹과 시세 서버가 공유하는 계약.
 * 가격은 원, 거래량은 주, 시각은 실제 시점의 Unix epoch 초(UTC) 단위다.
 */

export type Market = "KOSPI" | "KOSDAQ";

/** 종목 코드는 앞자리 0과 영문자가 올 수 있으므로 항상 문자열로 다룬다. */
export interface Stock {
  code: string;
  name: string;
  market: Market;
}

export interface Quote {
  code: string;
  price: number;
  /** 전일 종가 대비 등락액. 하락이면 음수 */
  change: number;
  /** 전일 종가 대비 등락률(%). 1.5는 1.5%를 뜻한다. */
  changeRate: number;
  /** 당일 누적 거래량 */
  volume: number;
  /** 시세 기준 시각 */
  time: number;
}

export interface StockDetail extends Stock {
  quote: Quote;
  prevClose: number;
  open: number;
  high: number;
  low: number;
  /** 시가총액(원) */
  marketCap: number;
  upperLimit: number;
  lowerLimit: number;
}

export const CANDLE_INTERVALS = ["1m", "5m", "30m", "1d", "1w", "1M"] as const;
export type CandleInterval = (typeof CANDLE_INTERVALS)[number];

export interface Candle {
  /** 봉 시작 시각. 일·주·월봉은 해당 기간 첫날의 00:00 KST */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** 해당 봉의 거래량 */
  volume: number;
}

/** PRE: 개장 전, OPEN: 정규장(평일 09:00~15:30 KST), CLOSED: 마감·주말·휴장일 */
export type MarketStatus = "PRE" | "OPEN" | "CLOSED";

/**
 * REST 계약 (기본 주소 http://localhost:4000)
 *   GET /api/health                                   -> Health
 *   GET /api/stocks?query=삼성                         -> Stock[] (종목명·코드·초성, 최대 20개)
 *   GET /api/stocks/:code                             -> StockDetail
 *   GET /api/quotes?codes=005930,000660               -> Quote[] (없는 코드는 제외)
 *   GET /api/candles/:code?interval=1d&limit=300      -> Candle[] (시간 오름차순)
 * 실패하면 4xx/5xx 상태와 ApiError를 반환한다.
 */
export interface Health {
  ok: true;
  /** mock: 가상 실시간 시세, public: 공공데이터포털의 일별 종가 */
  source: "mock" | "public";
  /** 현재 시세 제공처에서 볼 수 있는 봉 주기 */
  intervals: CandleInterval[];
  marketStatus: MarketStatus;
}

export interface ApiError {
  error: { code: "NOT_FOUND" | "BAD_REQUEST" | "UPSTREAM" | "INTERNAL"; message: string };
}

/** WebSocket 계약 (ws://localhost:4000/ws). subscribe는 구독 목록 전체를 교체한다. */
export type ClientMessage = { type: "subscribe"; codes: string[] };
export type ServerMessage =
  | { type: "quote"; quote: Quote }
  | { type: "error"; message: string };
