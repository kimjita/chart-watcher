import type { Candle, CandleInterval, Market, Quote, Stock, StockDetail } from "@stock/shared";
import { aggregateDaily } from "./candles.js";
import { kstMidnight, kstParts, priceLimit } from "./market.js";
import { UpstreamError, type MarketDataProvider } from "./provider.js";
import { searchIn } from "./stocks.js";

/** 금융위원회_주식시세정보: https://www.data.go.kr/data/15094808/openapi.do */
const ENDPOINT = "https://apis.data.go.kr/1160100/GetStockSecuritiesInfoService_V2/getStockPriceInfo_V2";
const PAGE_SIZE = 3000;
const MAX_PAGES = 20;
const TIMEOUT_MS = 20_000;
/** 시세는 하루 한 번 바뀌므로 새 기준일이 나왔는지만 가끔 확인한다. */
const REFRESH_SECONDS = 30 * 60;
const RETRY_SECONDS = 60;
/** 최신 기준일을 찾을 때 거슬러 올라갈 기간. 가장 긴 연휴보다 넉넉해야 한다. */
const LOOKBACK_DAYS = 20;
const HISTORY_BEGIN = "20200101";
/** 기준일을 찾는 데 쓰는, 매 거래일 시세가 있는 종목 */
const PROBE_CODE = "005930";
const DAY = 86_400;
const CLOSE_TIME = 15 * 3600 + 30 * 60;

/** 명세는 숫자형이지만 문자열로 올 수 있어 읽을 때 변환한다. */
type Row = Record<string, string | number | undefined>;

interface DayRow {
  stock: Stock;
  date: string;
  close: number;
  change: number;
  changeRate: number;
  open: number;
  high: number;
  low: number;
  volume: number;
  marketCap: number;
}

interface Snapshot {
  date: string;
  /** 시가총액이 큰 순서. 검색 결과도 이 순서를 따른다. */
  stocks: Stock[];
  rows: Map<string, DayRow>;
}

const GUIDES: Record<string, string> = {
  "20": "공공데이터포털에서 주식시세정보 활용신청이 승인되었는지 확인해 주세요.",
  "22": "공공데이터포털의 하루 호출 한도를 넘었습니다. 내일 다시 시도해 주세요.",
  "30": "공공데이터포털에 등록되지 않은 인증키입니다. 발급 직후라면 잠시 뒤 다시 시도해 주세요.",
  "31": "공공데이터포털 인증키의 사용 기간이 끝났습니다.",
};

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** 포털 공통 오류와 API 자체 오류를 사람이 읽을 수 있는 오류로 바꾸고, 정상이면 본문을 돌려준다. */
function readBody(payload: unknown): Record<string, unknown> {
  const root = isRecord(payload) ? payload : {};
  const gateway = isRecord(root.OpenAPI_ServiceResponse) ? root.OpenAPI_ServiceResponse.cmmMsgHeader : undefined;
  if (isRecord(gateway)) {
    const code = String(gateway.returnReasonCode ?? "");
    throw new UpstreamError(GUIDES[code] ?? `공공데이터포털 오류 (${code || "알 수 없음"})`);
  }
  const response = isRecord(root.response) ? root.response : root;
  const header = isRecord(response.header) ? response.header : {};
  const code = String(header.resultCode ?? "");
  if (code !== "00" || !isRecord(response.body)) {
    throw new UpstreamError(GUIDES[code] ?? `공공데이터포털 오류 (${code || "알 수 없는 응답"})`);
  }
  return response.body;
}

/** 결과가 없으면 items가 빈 문자열로, 하나면 배열이 아닌 객체로 올 수 있다. */
function readItems(body: Record<string, unknown>): Row[] {
  const item = isRecord(body.items) ? body.items.item : undefined;
  if (Array.isArray(item)) return item as Row[];
  return isRecord(item) ? [item as Row] : [];
}

function parseRow(row: Row): DayRow | null {
  // 코드 앞에 A가 붙어 오는 경우가 있다.
  const code = String(row.srtnCd ?? "").replace(/^A(?=.{6}$)/, "");
  const market = String(row.mrktCtg ?? "");
  const date = String(row.basDt ?? "");
  const close = Number(row.clpr);
  if (code.length !== 6 || !/^\d{8}$/.test(date) || !(close > 0) || (market !== "KOSPI" && market !== "KOSDAQ")) return null;
  // 거래가 정지된 날은 시가·고가·저가가 0으로 온다.
  const price = (value: unknown) => Number(value) || close;
  return {
    stock: { code, name: String(row.itmsNm ?? code), market: market satisfies Market },
    date,
    close,
    change: Number(row.vs) || 0,
    changeRate: Number(row.fltRt) || 0,
    open: price(row.mkp),
    high: price(row.hipr),
    low: price(row.lopr),
    volume: Number(row.trqu) || 0,
    marketCap: Number(row.mrktTotAmt) || 0,
  };
}

const toMidnight = (date: string) => kstMidnight(Number(date.slice(0, 4)), Number(date.slice(4, 6)), Number(date.slice(6)));

function toDate(epochSeconds: number): string {
  const { year, month, day } = kstParts(epochSeconds);
  return `${year}${String(month).padStart(2, "0")}${String(day).padStart(2, "0")}`;
}

const toQuote = (row: DayRow): Quote => ({
  code: row.stock.code,
  price: row.close,
  change: row.change,
  changeRate: row.changeRate,
  volume: row.volume,
  time: toMidnight(row.date) + CLOSE_TIME,
});

/**
 * 날짜순 일별 시세를 수정주가 일봉으로 바꾼다.
 * 전일 대비는 거래소 기준가에 대한 값이라, 종가에서 빼면 그날의 기준가가 된다. 기준가가 전일 종가와 다르면
 * 액면분할·무상증자·배당락 등이 있었던 것이므로 그 비율만큼 이전 가격을 모두 조정한다. 최근 가격은 바뀌지 않는다.
 */
export function toAdjustedCandles(rows: Pick<DayRow, "date" | "open" | "high" | "low" | "close" | "change" | "volume">[]): Candle[] {
  const candles: Candle[] = [];
  let factor = 1;
  for (let index = rows.length - 1; index >= 0; index -= 1) {
    const row = rows[index];
    const price = (value: number) => Math.round(value * factor);
    candles.push({
      time: toMidnight(row.date), open: price(row.open), high: price(row.high), low: price(row.low), close: price(row.close),
      volume: Math.round(row.volume / factor),
    });
    const basePrice = row.close - row.change;
    if (index > 0 && basePrice > 0) factor *= basePrice / rows[index - 1].close;
  }
  return candles.reverse();
}

interface PublicDataOptions {
  fetch?: typeof fetch;
  /** 현재 시각(epoch 초) */
  now?: () => number;
}

/** 공공데이터포털의 일별 종가를 제공한다. 실시간 시세와 분봉은 없다. */
export class PublicDataProvider implements MarketDataProvider {
  readonly source = "public" as const;
  readonly realtime = false;
  readonly intervals = ["1d", "1w", "1M"] as const satisfies CandleInterval[];

  private readonly key: string;
  private readonly request: typeof fetch;
  private readonly now: () => number;
  private snapshot: Snapshot | null = null;
  private checkAfter = 0;
  private loading: Promise<Snapshot> | null = null;
  private readonly history = new Map<string, { date: string; daily: Promise<Candle[]> }>();

  constructor(serviceKey: string, { fetch: request = fetch, now = () => Date.now() / 1000 }: PublicDataOptions = {}) {
    // 포털은 인코딩된 키와 디코딩된 키를 함께 준다. 어느 쪽을 넣어도 쓸 수 있게 맞춘다.
    this.key = serviceKey.includes("%") ? decodeURIComponent(serviceKey) : serviceKey;
    this.request = request;
    this.now = now;
  }

  async search(query: string): Promise<Stock[]> {
    return searchIn((await this.latest()).stocks, query);
  }

  async detail(code: string): Promise<StockDetail | undefined> {
    const row = (await this.latest()).rows.get(code);
    if (!row) return undefined;
    const prevClose = row.close - row.change;
    return {
      ...row.stock, quote: toQuote(row), prevClose, open: row.open, high: row.high, low: row.low,
      marketCap: row.marketCap, upperLimit: priceLimit(prevClose, 30), lowerLimit: priceLimit(prevClose, -30),
    };
  }

  async quotes(codes: string[]): Promise<Quote[]> {
    const { rows } = await this.latest();
    return codes.flatMap((code) => {
      const row = rows.get(code);
      return row ? [toQuote(row)] : [];
    });
  }

  async candles(code: string, interval: CandleInterval, limit: number): Promise<Candle[] | undefined> {
    const { date, rows } = await this.latest();
    if (!rows.has(code)) return undefined;
    if (interval !== "1d" && interval !== "1w" && interval !== "1M") return [];
    return aggregateDaily(await this.daily(code, date), interval).slice(-limit);
  }

  /** 최신 기준일의 전 종목 시세. 갱신에 실패하면 가지고 있던 시세를 계속 쓴다. */
  private latest(): Promise<Snapshot> {
    const current = this.snapshot;
    if (current && this.now() < this.checkAfter) return Promise.resolve(current);
    this.loading ??= this.refresh()
      .catch((error: unknown) => {
        if (!this.snapshot) throw error;
        this.checkAfter = this.now() + RETRY_SECONDS;
        return this.snapshot;
      })
      .finally(() => { this.loading = null; });
    return this.loading;
  }

  private async refresh(): Promise<Snapshot> {
    const recent = await this.load({ likeSrtnCd: PROBE_CODE, beginBasDt: toDate(this.now() - LOOKBACK_DAYS * DAY) });
    const date = recent.map((row) => row.date).sort().at(-1);
    if (!date) throw new UpstreamError("공공데이터포털에서 최근 시세를 찾지 못했습니다.");
    if (date !== this.snapshot?.date) {
      const rows = (await this.load({ basDt: date })).sort((a, b) => b.marketCap - a.marketCap);
      this.snapshot = { date, stocks: rows.map((row) => row.stock), rows: new Map(rows.map((row) => [row.stock.code, row])) };
      this.history.clear();
    }
    this.checkAfter = this.now() + REFRESH_SECONDS;
    return this.snapshot!;
  }

  /** 종목의 전체 일봉(수정주가). 한 번 받아 두면 다음 기준일까지 일·주·월봉에 함께 쓴다. */
  private daily(code: string, date: string): Promise<Candle[]> {
    const cached = this.history.get(code);
    if (cached?.date === date) return cached.daily;
    const daily = this.load({ likeSrtnCd: code, beginBasDt: HISTORY_BEGIN }).then((rows) =>
      toAdjustedCandles(
        rows.filter((row) => row.stock.code === code && row.date <= date).sort((a, b) => a.date.localeCompare(b.date)),
      ),
    );
    const entry = { date, daily };
    this.history.set(code, entry);
    daily.catch(() => { if (this.history.get(code) === entry) this.history.delete(code); });
    return daily;
  }

  private async load(params: Record<string, string>): Promise<DayRow[]> {
    const rows: Row[] = [];
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const body = await this.fetchPage(params, page);
      const items = readItems(body);
      rows.push(...items);
      if (items.length === 0 || rows.length >= Number(body.totalCount)) break;
    }
    return rows.flatMap((row) => parseRow(row) ?? []);
  }

  private async fetchPage(params: Record<string, string>, page: number): Promise<Record<string, unknown>> {
    const query = new URLSearchParams({
      serviceKey: this.key, resultType: "json", numOfRows: String(PAGE_SIZE), pageNo: String(page), ...params,
    });
    let text: string;
    let status: number;
    let ok: boolean;
    try {
      const response = await this.request(`${ENDPOINT}?${query}`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      status = response.status;
      ok = response.ok;
      text = await response.text();
    } catch {
      // 원래 오류에는 인증키가 든 주소가 섞일 수 있어 그대로 내보내지 않는다.
      throw new UpstreamError("공공데이터포털에 연결할 수 없습니다.");
    }
    let payload: unknown;
    try { payload = JSON.parse(text); }
    catch { throw new UpstreamError("공공데이터포털의 응답을 읽을 수 없습니다."); }
    const body = readBody(payload);
    if (!ok) throw new UpstreamError(`공공데이터포털에서 HTTP ${status} 오류가 발생했습니다.`);
    return body;
  }
}
