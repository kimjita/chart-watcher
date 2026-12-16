import { describe, expect, it, vi } from "vitest";
import { createMarketServer } from "./index.js";
import { kstMidnight, priceLimit } from "./market.js";
import { PublicDataProvider, toAdjustedCandles } from "./public-data.js";

const item = (basDt: string, over: Record<string, string> = {}) => ({
  basDt, srtnCd: "005930", isinCd: "KR7005930003", itmsNm: "삼성전자", mrktCtg: "KOSPI", clpr: "1010", vs: "10", fltRt: "1",
  mkp: "1000", hipr: "1020", lopr: "990", trqu: "500", trPrc: "0", lstgStCnt: "1", mrktTotAmt: "9000", ...over,
});
const other = (basDt: string, over: Record<string, string> = {}) =>
  item(basDt, { srtnCd: "000660", itmsNm: "SK하이닉스", mrktTotAmt: "9999", ...over });
const days = ["20261130", "20261201", "20261204", "20261207"];
const NOW = kstMidnight(2026, 12, 8) + 14 * 3600;

const ok = (items: unknown[], totalCount = items.length) =>
  ({ response: { header: { resultCode: "00", resultMsg: "NORMAL" }, body: { totalCount, items: items.length ? { item: items } : "" } } });
const gatewayError = (code: string) => ({ OpenAPI_ServiceResponse: { cmmMsgHeader: { returnReasonCode: code } } });

/** 1,000원을 유지하다가 마지막 날 10원 오른다. */
const history = days.flatMap((day) => {
  const over: Record<string, string> = day === days.at(-1) ? {} : { clpr: "1000", vs: "0", fltRt: "0" };
  return [item(day, over), other(day, over)];
});

/** 조건에 맞는 행을 돌려주는 가짜 포털 */
function fakePortal(rows = history) {
  const state = { rows, reply: null as null | (() => unknown), pageSize: Infinity, status: 200 };
  const request = vi.fn(async (input: unknown) => {
    const params = new URL(String(input)).searchParams;
    if (state.reply) return new Response(JSON.stringify(state.reply()), { status: state.status });
    const found = state.rows.filter((row) =>
      (!params.has("basDt") || row.basDt === params.get("basDt")) &&
      (!params.has("beginBasDt") || row.basDt >= params.get("beginBasDt")!) &&
      (!params.has("likeSrtnCd") || row.srtnCd.includes(params.get("likeSrtnCd")!)));
    const size = Math.min(state.pageSize, Number(params.get("numOfRows")));
    const start = (Number(params.get("pageNo")) - 1) * size;
    return new Response(JSON.stringify(ok(found.slice(start, start + size), found.length)), { status: state.status });
  });
  return { state, request: request as unknown as typeof fetch, calls: () => request.mock.calls.map(([url]) => new URL(String(url)).searchParams) };
}

describe("PublicDataProvider", () => {
  it("최신 기준일의 종가를 시세로 제공한다", async () => {
    const provider = new PublicDataProvider("key", { fetch: fakePortal().request, now: () => NOW });
    const detail = (await provider.detail("005930"))!;
    expect(detail).toMatchObject({ name: "삼성전자", market: "KOSPI", prevClose: 1000, open: 1000, high: 1020, low: 990, marketCap: 9000 });
    expect(detail.quote).toEqual({ code: "005930", price: 1010, change: 10, changeRate: 1, volume: 500, time: kstMidnight(2026, 12, 7) + 15.5 * 3600 });
    expect(await provider.detail("999999")).toBeUndefined();
    expect(await provider.quotes(["000660", "999999"])).toHaveLength(1);
  });

  it("전체 종목을 검색하고 시가총액이 큰 종목을 먼저 보여 준다", async () => {
    const portal = fakePortal([item("20261207"), item("20261207", { srtnCd: "005935", itmsNm: "삼성전자우", mrktTotAmt: "99999" }), item("20261207", { srtnCd: "999990", itmsNm: "삼성코넥스", mrktCtg: "KONEX" })]);
    const provider = new PublicDataProvider("key", { fetch: portal.request, now: () => NOW });
    expect((await provider.search("ㅅㅅ")).map((stock) => stock.code)).toEqual(["005935", "005930"]);
  });

  it("일봉을 주·월봉으로 묶고, 종목 이력은 한 번만 조회한다", async () => {
    const portal = fakePortal();
    const provider = new PublicDataProvider("key", { fetch: portal.request, now: () => NOW });
    const [daily, weekly, monthly] = await Promise.all((["1d", "1w", "1M"] as const).map((interval) => provider.candles("005930", interval, 10)));
    expect(daily).toHaveLength(4);
    expect(weekly!.map((candle) => [candle.time, candle.volume])).toEqual([[kstMidnight(2026, 11, 30), 1500], [kstMidnight(2026, 12, 7), 500]]);
    expect(monthly!.map((candle) => candle.volume)).toEqual([500, 1500]);
    // 기준일 확인, 전 종목, 종목 이력
    expect(portal.calls()).toHaveLength(3);
    expect(await provider.candles("005930", "1d", 2)).toHaveLength(2);
    expect(await provider.candles("999999", "1d", 2)).toBeUndefined();
  });

  it("거래 정지일의 0원 시가·고가·저가는 종가로 채운다", async () => {
    const portal = fakePortal([item("20261207", { mkp: "0", hipr: "0", lopr: "0", trqu: "0" })]);
    const candles = await new PublicDataProvider("key", { fetch: portal.request, now: () => NOW }).candles("005930", "1d", 1);
    expect(candles![0]).toMatchObject({ open: 1010, high: 1010, low: 1010, close: 1010, volume: 0 });
  });

  it("여러 쪽으로 나뉜 결과를 모두 받는다", async () => {
    const portal = fakePortal();
    portal.state.pageSize = 3;
    expect(await new PublicDataProvider("key", { fetch: portal.request, now: () => NOW }).candles("005930", "1d", 10)).toHaveLength(4);
  });

  it("새 기준일이 나오면 시세와 이력을 바꾸고, 갱신에 실패하면 기존 시세를 유지한다", async () => {
    const portal = fakePortal();
    let now = NOW;
    const provider = new PublicDataProvider("key", { fetch: portal.request, now: () => now });
    await provider.candles("005930", "1d", 10);
    portal.state.reply = () => gatewayError("22");
    now += 3600;
    expect((await provider.quotes(["005930"]))[0].price).toBe(1010);
    portal.state.reply = null;
    portal.state.rows = [...portal.state.rows, item("20261208", { clpr: "1100" })];
    now += 3600;
    expect((await provider.quotes(["005930"]))[0].price).toBe(1100);
    expect(await provider.candles("005930", "1d", 10)).toHaveLength(5);
  });

  it("인코딩된 키와 디코딩된 키를 똑같이 보낸다", async () => {
    for (const key of ["a+b/c==", "a%2Bb%2Fc%3D%3D"]) {
      const portal = fakePortal();
      await new PublicDataProvider(key, { fetch: portal.request, now: () => NOW }).quotes([]);
      expect(portal.calls()[0].get("serviceKey")).toBe("a+b/c==");
    }
  });

  it("실패 원인을 알리되 인증키는 드러내지 않고, 다음 요청에서 다시 시도한다", async () => {
    const portal = fakePortal();
    const provider = new PublicDataProvider("SECRET", { fetch: portal.request, now: () => NOW });
    portal.state.reply = () => gatewayError("30");
    await expect(provider.quotes(["005930"])).rejects.toThrow("등록되지 않은 인증키");
    portal.state.reply = () => { throw new Error("https://x?serviceKey=SECRET"); };
    const error = await provider.quotes(["005930"]).catch((cause: Error) => cause);
    expect(String(error)).not.toContain("SECRET");
    portal.state.reply = null;
    expect(await provider.quotes(["005930"])).toHaveLength(1);
  });

  it("정상 JSON이 와도 HTTP 500은 거절하고, HTTP 403의 키 오류 안내는 유지한다", async () => {
    const portal = fakePortal();
    const provider = new PublicDataProvider("SECRET", { fetch: portal.request, now: () => NOW });
    portal.state.status = 500;
    await expect(provider.quotes(["005930"])).rejects.toThrow("HTTP 500");
    expect(String(await provider.quotes(["005930"]).catch((error: Error) => error))).not.toContain("SECRET");

    portal.state.status = 403;
    portal.state.reply = () => gatewayError("30");
    await expect(provider.quotes(["005930"])).rejects.toThrow("등록되지 않은 인증키");
    expect(String(await provider.quotes(["005930"]).catch((error: Error) => error))).not.toContain("SECRET");
  });
});

describe("toAdjustedCandles", () => {
  const row = (date: string, close: number, change: number, volume = 100) =>
    ({ date, open: close, high: close, low: close, close, change, volume });

  it("5대 1 분할 전 가격은 나누고 거래량은 곱한다", () => {
    const candles = toAdjustedCandles([row("20210414", 560_000, 0), row("20210415", 120_000, 8_000)]);
    expect(candles[0]).toMatchObject({ open: 112_000, high: 112_000, low: 112_000, close: 112_000, volume: 500 });
    expect(candles[1]).toMatchObject({ close: 120_000, volume: 100 });
  });
  it("여러 번 바뀐 기준가를 누적하고 병합도 처리한다", () => {
    const candles = toAdjustedCandles([row("20210101", 1_000, 0), row("20210104", 500, 0), row("20210105", 5_000, 0)]);
    expect(candles.map((candle) => candle.close)).toEqual([5_000, 5_000, 5_000]);
  });
  it("평소의 등락은 바꾸지 않는다", () => {
    const closes = [1_000, 1_300, 910];
    const candles = toAdjustedCandles([row("20210101", 1_000, 0), row("20210104", 1_300, 300), row("20210105", 910, -390)]);
    expect(candles.map((candle) => candle.close)).toEqual(closes);
  });
});

describe("공공데이터를 쓰는 서버", () => {
  it("제공 주기를 알리고 분봉은 거절하며 제공처 오류는 502로 돌려준다", async () => {
    const portal = fakePortal();
    const app = createMarketServer(0, new PublicDataProvider("key", { fetch: portal.request, now: () => NOW }));
    await app.listen();
    const { port } = app.server.address() as { port: number };
    const get = (path: string) => fetch(`http://127.0.0.1:${port}/api/${path}`);
    try {
      portal.state.reply = () => gatewayError("30");
      const failed = await get("stocks/005930");
      expect(failed.status).toBe(502);
      expect(await failed.json()).toMatchObject({ error: { code: "UPSTREAM" } });
      portal.state.reply = null;
      expect(await (await get("health")).json()).toMatchObject({ source: "public", intervals: ["1d", "1w", "1M"] });
      expect((await get("candles/005930?interval=1m")).status).toBe(400);
      expect((await get("candles/005930?interval=1d")).status).toBe(200);
    } finally {
      await app.close();
    }
  });

  it("HTTP 500의 정상 모양 본문을 502 UPSTREAM으로 돌려준다", async () => {
    const portal = fakePortal();
    portal.state.status = 500;
    const app = createMarketServer(0, new PublicDataProvider("key", { fetch: portal.request, now: () => NOW }));
    await app.listen();
    const { port } = app.server.address() as { port: number };
    try {
      const response = await fetch(`http://127.0.0.1:${port}/api/stocks/005930`);
      expect(response.status).toBe(502);
      expect(await response.json()).toMatchObject({ error: { code: "UPSTREAM", message: expect.stringContaining("HTTP 500") } });
    } finally { await app.close(); }
  });
});

describe("priceLimit", () => {
  it("상·하한가는 30%를 넘지 않는 호가다", () => {
    expect([priceLimit(52_500, 30), priceLimit(52_500, -30)]).toEqual([68_200, 36_750]);
    expect([priceLimit(1_015, 30), priceLimit(1_015, -30)]).toEqual([1_319, 711]);
  });
});
