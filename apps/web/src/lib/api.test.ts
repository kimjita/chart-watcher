import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getHealth, getQuotes } from "./api";

const fetchMock = vi.fn<typeof fetch>();
/** 중단 신호가 올 때까지 응답하지 않는 서버 */
const hang: typeof fetch = (_, init) =>
  new Promise((_resolve, reject) => {
    const signal = init!.signal!;
    signal.addEventListener("abort", () => reject(signal.reason));
  });

beforeEach(() => vi.stubGlobal("fetch", fetchMock.mockReset()));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("요청 중단", () => {
  it("제한 시간이 지나면 한국어 메시지가 있는 오류를 던진다", async () => {
    const timeout = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(timeout.signal);
    fetchMock.mockImplementation(hang);
    const request = getHealth(new AbortController().signal);
    timeout.abort(new DOMException("signal timed out", "TimeoutError"));
    await expect(request).rejects.toThrow("시세 서버가 응답하지 않습니다.");
  });

  it("호출한 쪽에서 취소하면 시간 초과로 바꾸지 않는다", async () => {
    fetchMock.mockImplementation(hang);
    const controller = new AbortController();
    const request = getHealth(controller.signal);
    controller.abort();
    await expect(request).rejects.toMatchObject({ name: "AbortError" });
  });

  it("연결 실패는 TypeError 그대로 전달한다", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(getHealth()).rejects.toBeInstanceOf(TypeError);
  });
});

describe("getQuotes", () => {
  const requestedCodes = () =>
    fetchMock.mock.calls.map(([url]) => new URL(String(url)).searchParams.get("codes")!.split(","));

  beforeEach(() => {
    fetchMock.mockImplementation(async (url) =>
      Response.json(new URL(String(url)).searchParams.get("codes")!.split(",").map((code) => ({ code }))),
    );
  });

  it("100개씩 나눠 요청하고 순서대로 합친다", async () => {
    const codes = Array.from({ length: 201 }, (_, index) => String(index).padStart(6, "0"));
    expect((await getQuotes(codes)).map(({ code }) => code)).toEqual(codes);
    expect(requestedCodes().map((chunk) => chunk.length)).toEqual([100, 100, 1]);
  });

  it("100개까지는 한 번만 요청하고, 종목이 없으면 요청하지 않는다", async () => {
    await getQuotes(Array.from({ length: 100 }, (_, index) => String(index)));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(await getQuotes([])).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
