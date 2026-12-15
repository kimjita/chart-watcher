import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { CANDLE_INTERVALS, type ApiError, type ClientMessage, type Health, type ServerMessage } from "@stock/shared";
import { hasHolidayData } from "./holidays.js";
import { kstParts, marketStatus } from "./market.js";
import { MockMarketDataProvider } from "./provider.js";
import { searchStocks, STOCKS, STOCK_BY_CODE } from "./stocks.js";

const ALLOWED_ORIGIN = "http://localhost:3000";
const provider = new MockMarketDataProvider(STOCKS, searchStocks);
const codePattern = /^[0-9A-Za-z]{6}$/;

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(value));
}
function sendError(res: ServerResponse, status: number, code: ApiError["error"]["code"], message: string): void {
  sendJson(res, status, { error: { code, message } } satisfies ApiError);
}
function badRequest(res: ServerResponse, message: string): void { sendError(res, 400, "BAD_REQUEST", message); }
function headerOrigin(req: IncomingMessage): string | undefined {
  const origin = req.headers.origin;
  return typeof origin === "string" ? origin : undefined;
}

function handleRequest(req: IncomingMessage, res: ServerResponse): void {
  const origin = headerOrigin(req);
  if (origin && origin !== ALLOWED_ORIGIN) {
    sendError(res, 403, "BAD_REQUEST", "허용되지 않은 Origin입니다.");
    return;
  }
  if (origin === ALLOWED_ORIGIN) {
    res.setHeader("Access-Control-Allow-Origin", ALLOWED_ORIGIN);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  }
  if (req.method === "OPTIONS") { res.statusCode = 204; res.end(); return; }
  if (req.method !== "GET") { sendError(res, 405, "BAD_REQUEST", "GET 요청만 지원합니다."); return; }

  let url: URL;
  try { url = new URL(req.url ?? "/", "http://127.0.0.1"); }
  catch { badRequest(res, "요청 주소가 올바르지 않습니다."); return; }

  if (url.pathname === "/api/health") {
    const body: Health = { ok: true, source: provider.source, marketStatus: marketStatus() };
    sendJson(res, 200, body); return;
  }
  if (url.pathname === "/api/stocks") {
    const queryValues = url.searchParams.getAll("query");
    if (queryValues.length > 1 || (queryValues[0]?.length ?? 0) > 80) { badRequest(res, "검색어는 한 번만, 80자 이내로 입력해 주세요."); return; }
    const query = queryValues[0] ?? "";
    if (!query.trim()) { sendJson(res, 200, []); return; }
    sendJson(res, 200, provider.search(query).slice(0, 20)); return;
  }
  if (url.pathname === "/api/quotes") {
    const codesValue = url.searchParams.getAll("codes");
    if (codesValue.length !== 1 || !codesValue[0] || codesValue[0].length > 1000) { badRequest(res, "codes에 종목 코드를 쉼표로 구분해 입력해 주세요."); return; }
    const codes = codesValue[0].split(",");
    if (codes.length > 100 || codes.some((code) => !codePattern.test(code))) { badRequest(res, "종목 코드는 영문 또는 숫자 6자리로 입력해 주세요."); return; }
    sendJson(res, 200, provider.quotes([...new Set(codes)])); return;
  }
  const detailMatch = url.pathname.match(/^\/api\/stocks\/([^/]+)$/);
  if (detailMatch) {
    let code: string;
    try { code = decodeURIComponent(detailMatch[1]); } catch { badRequest(res, "종목 코드가 올바르지 않습니다."); return; }
    if (!codePattern.test(code)) { badRequest(res, "종목 코드는 영문 또는 숫자 6자리로 입력해 주세요."); return; }
    const detail = provider.detail(code);
    if (!detail) { sendError(res, 404, "NOT_FOUND", "종목을 찾을 수 없습니다."); return; }
    sendJson(res, 200, detail); return;
  }
  const candleMatch = url.pathname.match(/^\/api\/candles\/([^/]+)$/);
  if (candleMatch) {
    let code: string;
    try { code = decodeURIComponent(candleMatch[1]); } catch { badRequest(res, "종목 코드가 올바르지 않습니다."); return; }
    if (!codePattern.test(code)) { badRequest(res, "종목 코드는 영문 또는 숫자 6자리로 입력해 주세요."); return; }
    if (url.searchParams.getAll("interval").length !== 1 || !CANDLE_INTERVALS.includes(url.searchParams.get("interval") as typeof CANDLE_INTERVALS[number])) {
      badRequest(res, "interval은 1m, 5m, 30m, 1d, 1w, 1M 중 하나여야 합니다."); return;
    }
    const limitText = url.searchParams.get("limit") ?? "300";
    if (!/^\d{1,4}$/.test(limitText)) { badRequest(res, "limit은 1~1000 사이의 정수여야 합니다."); return; }
    const limit = Number(limitText);
    if (limit < 1 || limit > 1000) { badRequest(res, "limit은 1~1000 사이의 정수여야 합니다."); return; }
    const result = provider.candles(code, url.searchParams.get("interval") as typeof CANDLE_INTERVALS[number], limit);
    if (!result) { sendError(res, 404, "NOT_FOUND", "종목을 찾을 수 없습니다."); return; }
    sendJson(res, 200, result); return;
  }
  sendError(res, 404, "NOT_FOUND", "없는 경로입니다.");
}

export function createMarketServer(port = Number(process.env.PORT ?? 4000)) {
  const server = createServer(handleRequest);
  const wss = new WebSocketServer({ noServer: true });
  const subscriptions = new Map<WebSocket, string[]>();
  server.on("upgrade", (req, socket, head) => {
    const origin = headerOrigin(req);
    let path = "";
    try { path = new URL(req.url ?? "/", "http://127.0.0.1").pathname; } catch { /* 잘못된 요청은 거절 */ }
    if (path !== "/ws" || (origin && origin !== ALLOWED_ORIGIN)) { socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"); socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit("connection", ws, req));
  });
  wss.on("connection", (ws) => {
    subscriptions.set(ws, []);
    ws.on("message", (raw, isBinary) => {
      if (isBinary) { ws.send(JSON.stringify({ type: "error", message: "텍스트 JSON 메시지만 지원합니다." } satisfies ServerMessage)); return; }
      let message: unknown;
      try { message = JSON.parse(raw.toString()); } catch {
        ws.send(JSON.stringify({ type: "error", message: "JSON 형식의 메시지가 필요합니다." } satisfies ServerMessage)); return;
      }
      const request = message as Partial<ClientMessage>;
      if (request.type !== "subscribe" || !Array.isArray(request.codes) || request.codes.length > 100 ||
        request.codes.some((code) => typeof code !== "string" || !codePattern.test(code))) {
        ws.send(JSON.stringify({ type: "error", message: "subscribe와 6자리 종목 코드 목록을 보내 주세요." } satisfies ServerMessage)); return;
      }
      subscriptions.set(ws, [...new Set(request.codes.filter((code) => STOCK_BY_CODE.has(code)))]);
    });
    ws.on("close", () => subscriptions.delete(ws));
    ws.on("error", () => subscriptions.delete(ws));
  });
  const timer = setInterval(() => {
    const now = Date.now() / 1000;
    for (const [ws, codes] of subscriptions) {
      if (ws.readyState !== WebSocket.OPEN) { subscriptions.delete(ws); continue; }
      for (const quote of provider.quotes(codes, now)) {
        ws.send(JSON.stringify({ type: "quote", quote } satisfies ServerMessage));
      }
    }
  }, 1000);
  return {
    server, wss,
    listen(): Promise<void> {
      return new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(port, "127.0.0.1", () => { server.off("error", reject); resolve(); });
      });
    },
    close(): Promise<void> {
      clearInterval(timer);
      for (const ws of wss.clients) ws.close();
      return new Promise((resolve, reject) => {
        wss.close((wsError) => {
          server.close((serverError) => {
            const error = wsError || serverError;
            if (error) reject(error); else resolve();
          });
        });
      });
    },
  };
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const app = createMarketServer();
  const { year } = kstParts(Date.now() / 1000);
  if (!hasHolidayData(year)) console.warn(`${year}년 휴장일 정보가 없어 공휴일을 거래일로 계산합니다. holidays.ts를 갱신하세요.`);
  void app.listen().then(() => console.log(`시세 서버 실행 중: http://localhost:${process.env.PORT ?? 4000}`));
}
