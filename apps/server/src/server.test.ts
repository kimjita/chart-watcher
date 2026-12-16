import { afterAll, beforeAll, describe, expect, it } from "vitest";
import WebSocket from "ws";
import { createMarketServer } from "./index.js";

const app = createMarketServer(0);
let baseUrl = "";
beforeAll(async () => {
  await app.listen();
  const address = app.server.address();
  if (!address || typeof address === "string") throw new Error("테스트 서버 주소를 확인할 수 없습니다.");
  baseUrl = `http://127.0.0.1:${address.port}`;
});
afterAll(async () => { await app.close(); });

describe("REST 계약", () => {
  it("health, 검색, 상세, 시세, 캔들을 반환한다", async () => {
    const health = await fetch(`${baseUrl}/api/health`).then((response) => response.json());
    expect(health).toMatchObject({ ok: true, source: "mock" });
    expect((await fetch(`${baseUrl}/api/stocks?query=ㅅㅅㅈㅈ`).then((response) => response.json()))[0].code).toBe("005930");
    const detailResponse = await fetch(`${baseUrl}/api/stocks/005930`);
    const detail = await detailResponse.json();
    expect(detailResponse.status).toBe(200);
    expect(detail.quote.code).toBe("005930");
    expect((await fetch(`${baseUrl}/api/quotes?codes=005930,999999`).then((response) => response.json()))).toHaveLength(1);
    const candles = await fetch(`${baseUrl}/api/candles/005930?interval=1d&limit=10`).then((response) => response.json());
    expect(candles).toHaveLength(10);
    expect(candles[0].time).toBeLessThan(candles.at(-1).time);
  });

  it("입력을 검증하고 계약에 맞는 오류를 돌려준다", async () => {
    const bad = await fetch(`${baseUrl}/api/candles/005930?interval=2d`);
    expect(bad.status).toBe(400);
    expect(await bad.json()).toMatchObject({ error: { code: "BAD_REQUEST" } });
    const tooMany = await fetch(`${baseUrl}/api/quotes?codes=${Array(101).fill("005930").join(",")}`);
    expect(tooMany.status).toBe(400);
    expect(await tooMany.json()).toMatchObject({ error: { message: expect.stringContaining("최대 100개") } });
    const missing = await fetch(`${baseUrl}/api/stocks/999999`);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
    const denied = await fetch(`${baseUrl}/api/health`, { headers: { Origin: "https://example.com" } });
    expect(denied.status).toBe(403);
    const allowed = await fetch(`${baseUrl}/api/health`, { headers: { Origin: "http://localhost:3000" } });
    expect(allowed.headers.get("access-control-allow-origin")).toBe("http://localhost:3000");
  });
});

describe("WebSocket 계약", () => {
  it("구독을 교체하고 해당 종목 시세를 보내며 허용 Origin만 연결한다", async () => {
    const address = app.server.address();
    if (!address || typeof address === "string") throw new Error("테스트 서버 주소를 확인할 수 없습니다.");
    const socket = new WebSocket(`ws://127.0.0.1:${address.port}/ws`, { origin: "http://localhost:3000" });
    await new Promise<void>((resolve, reject) => { socket.once("open", resolve); socket.once("error", reject); });
    socket.send(JSON.stringify({ type: "subscribe", codes: ["005930"] }));
    socket.send(JSON.stringify({ type: "subscribe", codes: ["000660"] }));
    const message = await new Promise<any>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("시세 수신 시간 초과")), 2500);
      socket.once("message", (raw) => { clearTimeout(timeout); resolve(JSON.parse(raw.toString())); });
    });
    expect(message.type).toBe("quote");
    expect(message.quote.code).toBe("000660");
    socket.send(JSON.stringify({ type: "subscribe", codes: Array(1000).fill("005930") }));
    const largeSubscription = await new Promise<any>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("대량 구독 시세 수신 시간 초과")), 2500);
      socket.once("message", (raw) => { clearTimeout(timeout); resolve(JSON.parse(raw.toString())); });
    });
    expect(largeSubscription.type).toBe("quote");
    expect(largeSubscription.quote.code).toBe("005930");
    socket.send(JSON.stringify({ type: "subscribe", codes: Array(1001).fill("005930") }));
    const rejectedSubscription = await new Promise<any>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("초과 구독 오류 응답 시간 초과")), 2500);
      socket.once("message", (raw) => { clearTimeout(timeout); resolve(JSON.parse(raw.toString())); });
    });
    expect(rejectedSubscription.type).toBe("error");
    socket.close();

    const rejected = new WebSocket(`ws://127.0.0.1:${address.port}/ws`, { origin: "https://example.com" });
    await expect(new Promise<void>((resolve, reject) => {
      rejected.once("open", resolve);
      rejected.once("error", reject);
    })).rejects.toBeTruthy();
  });
});
