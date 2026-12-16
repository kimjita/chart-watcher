import type { Candle, Quote } from "@stock/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getCandles, getQuotes } from "@/lib/api";
import { subscribeQuotes } from "@/lib/quote-stream";
import { startCandleFeed } from "./candle-feed";

vi.mock("@/lib/api", () => ({ getCandles: vi.fn(), getQuotes: vi.fn() }));
vi.mock("@/lib/quote-stream", () => ({ subscribeQuotes: vi.fn() }));

const kst = (text: string) => Date.parse(`${text}+09:00`) / 1000;
const quote = (time: string, price: number, volume: number): Quote => ({
  code: "005930", price, change: 0, changeRate: 0, volume, time: kst(time),
});
const bar: Candle = { time: kst("2026-03-12T10:00:00"), open: 100, high: 100, low: 100, close: 100, volume: 50 };

const unsubscribe = vi.fn();
let emit: (quote: Quote) => void;
let reconnect: (() => void) | undefined;

function start() {
  const callbacks = { onSnapshot: vi.fn(), onUpdate: vi.fn(), onError: vi.fn() };
  return { ...callbacks, feed: startCandleFeed({ code: "005930", interval: "1m", ...callbacks }) };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(subscribeQuotes).mockImplementation((_, listener, onReconnect) => {
    emit = listener;
    reconnect = onReconnect;
    return unsubscribe;
  });
  vi.mocked(getCandles).mockResolvedValue([bar]);
  vi.mocked(getQuotes).mockResolvedValue([quote("2026-03-12T10:00:10", 100, 1000)]);
});

it("조회 중 도착한 시세를 첫 결과에 반영한다", async () => {
  const { onSnapshot, onUpdate } = start();
  emit(quote("2026-03-12T10:00:20", 103, 1004));
  await vi.waitFor(() => expect(onSnapshot).toHaveBeenCalled());
  expect(onSnapshot).toHaveBeenCalledWith([{ ...bar, high: 103, close: 103, volume: 54 }], true);
  expect(onUpdate).not.toHaveBeenCalled();
});

it("중지한 뒤 도착한 응답은 전달하지 않는다", async () => {
  let resolve!: (candles: Candle[]) => void;
  vi.mocked(getCandles).mockReturnValue(new Promise((done) => (resolve = done)));
  const { feed, onSnapshot, onError } = start();
  feed.stop();
  resolve([bar]);
  await new Promise((done) => setTimeout(done));
  expect(onSnapshot).not.toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
  expect(unsubscribe).toHaveBeenCalledOnce();
});

it("새 봉이 생기면 한 번만 재조회하고, 실패해도 기존 봉을 유지한다", async () => {
  const { onSnapshot, onUpdate, onError } = start();
  await vi.waitFor(() => expect(onSnapshot).toHaveBeenCalled());
  vi.mocked(getCandles).mockRejectedValue(new Error("실패"));
  emit(quote("2026-03-12T10:01:00", 101, 1005));
  emit(quote("2026-03-12T10:01:01", 102, 1006));
  await new Promise((done) => setTimeout(done));
  expect(getCandles).toHaveBeenCalledTimes(2);
  expect(onUpdate).toHaveBeenLastCalledWith(expect.objectContaining({ open: 101, close: 102, volume: 6 }));
  expect(onError).not.toHaveBeenCalled();
});

it("첫 조회 실패만 오류로 알리고, 시세 조회만 실패하면 봉은 표시한다", async () => {
  vi.mocked(getQuotes).mockRejectedValue(new Error("실패"));
  const ok = start();
  await vi.waitFor(() => expect(ok.onSnapshot).toHaveBeenCalledWith([bar], true));

  const error = new Error("없는 종목입니다.");
  vi.mocked(getCandles).mockRejectedValue(error);
  const failed = start();
  await vi.waitFor(() => expect(failed.onError).toHaveBeenCalledWith(error));
});

describe("다시 조회", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("첫 조회에 실패하면 간격을 늘려 가며 다시 시도하고, 성공하면 첫 결과로 전달한다", async () => {
    vi.mocked(getCandles).mockRejectedValue(new TypeError("Failed to fetch"));
    const { feed, onSnapshot, onError } = start();
    await vi.advanceTimersByTimeAsync(0);
    expect(onError).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(5_000);
    expect(getCandles).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(9_999);
    expect(getCandles).toHaveBeenCalledTimes(2);

    vi.mocked(getCandles).mockResolvedValue([bar]);
    await vi.advanceTimersByTimeAsync(1);
    expect(onSnapshot).toHaveBeenCalledExactlyOnceWith([bar], true);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(getCandles).toHaveBeenCalledTimes(3);
    feed.stop();
  });

  it("중지하면 예약된 재시도를 취소한다", async () => {
    vi.mocked(getCandles).mockRejectedValue(new Error("실패"));
    const { feed } = start();
    await vi.advanceTimersByTimeAsync(0);
    feed.stop();
    await vi.advanceTimersByTimeAsync(120_000);
    expect(getCandles).toHaveBeenCalledTimes(1);
  });

  it("다시 연결되면 끊긴 사이의 고가를 서버 값으로 채운다", async () => {
    const { feed, onSnapshot } = start();
    await vi.advanceTimersByTimeAsync(0);
    const server = { ...bar, high: 130 };
    vi.mocked(getCandles).mockResolvedValue([server]);
    reconnect?.();
    await vi.advanceTimersByTimeAsync(0);
    expect(onSnapshot).toHaveBeenLastCalledWith([server], false);
    feed.stop();
  });

  it("조회 중에 다시 연결되면 그 조회가 끝난 뒤 한 번 더 조회한다", async () => {
    let resolve!: (candles: Candle[]) => void;
    vi.mocked(getCandles).mockReturnValueOnce(new Promise((done) => (resolve = done)));
    const { feed } = start();
    reconnect?.();
    reconnect?.();
    expect(getCandles).toHaveBeenCalledTimes(1);
    resolve([bar]);
    await vi.advanceTimersByTimeAsync(0);
    expect(getCandles).toHaveBeenCalledTimes(2);
    feed.stop();
  });
});
