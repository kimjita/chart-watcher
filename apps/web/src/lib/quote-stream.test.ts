import { afterEach, beforeEach, expect, it, vi } from "vitest";

class FakeSocket {
  static readonly OPEN = 1;
  static all: FakeSocket[] = [];
  readyState = 0;
  send = vi.fn();
  onopen?: () => void;
  onclose?: () => void;
  onmessage?: (event: { data: string }) => void;
  constructor() {
    FakeSocket.all.push(this);
  }
  open() {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }
  close() {
    this.readyState = 3;
    this.onclose?.();
  }
}

let subscribeQuotes: typeof import("./quote-stream").subscribeQuotes;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.resetModules();
  FakeSocket.all = [];
  vi.stubGlobal("WebSocket", FakeSocket);
  ({ subscribeQuotes } = await import("./quote-stream"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("처음 연결될 때는 알리지 않고, 끊겼다가 다시 연결되면 알린다", () => {
  const onReconnect = vi.fn();
  subscribeQuotes(["005930"], vi.fn(), onReconnect);
  FakeSocket.all[0].open();
  expect(onReconnect).not.toHaveBeenCalled();

  FakeSocket.all[0].close();
  vi.advanceTimersByTime(2000);
  expect(onReconnect).not.toHaveBeenCalled();
  FakeSocket.all[1].open();
  expect(onReconnect).toHaveBeenCalledOnce();
  expect(FakeSocket.all[1].send).toHaveBeenCalledWith(JSON.stringify({ type: "subscribe", codes: ["005930"] }));
});

it("첫 연결에 실패한 뒤 연결되어도 알린다", () => {
  const onReconnect = vi.fn();
  subscribeQuotes(["005930"], vi.fn(), onReconnect);
  FakeSocket.all[0].close();
  vi.advanceTimersByTime(2000);
  FakeSocket.all[1].open();
  expect(onReconnect).toHaveBeenCalledOnce();
});

it("구독을 해제하면 알리지 않는다", () => {
  const onReconnect = vi.fn();
  const unsubscribe = subscribeQuotes(["005930"], vi.fn(), onReconnect);
  subscribeQuotes(["000660"], vi.fn());
  FakeSocket.all[0].open();
  FakeSocket.all[0].close();
  unsubscribe();
  vi.advanceTimersByTime(2000);
  FakeSocket.all[1].open();
  expect(onReconnect).not.toHaveBeenCalled();
});
