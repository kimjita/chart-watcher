import { describe, expect, it, vi } from "vitest";
import type { PriceAlert } from "./alerts";
import { createAlertStore, STORAGE_KEY } from "./alert-store";

const alert = (id: string): PriceAlert => ({
  id,
  stock: { code: "005930", name: "삼성전자", market: "KOSPI" },
  kind: "priceAbove",
  value: 100,
  state: "cleared",
});
const quote = (price: number, time = 1) => ({ code: "005930", price, change: 0, changeRate: 0, volume: 1, time });

function memoryStorage() {
  const data = new Map<string, string>();
  return { getItem: (key: string) => data.get(key) ?? null, setItem: vi.fn((key: string, value: string) => void data.set(key, value)) };
}

describe("createAlertStore", () => {
  it("상태가 바뀔 때만 저장한다", () => {
    const storage = memoryStorage();
    const store = createAlertStore(() => storage);
    store.update(() => [alert("a")]);
    storage.setItem.mockClear();
    expect(store.observe(quote(90))).toEqual([]);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(store.observe(quote(100)).map((item) => item.id)).toEqual(["a"]);
    expect(store.observe(quote(110))).toEqual([]);
    expect(createAlertStore(() => storage).getSnapshot().alerts[0].state).toBe("fired");
  });
  it("늦게 도착한 이전 시세로 울리거나 기준을 바꾸지 않는다", () => {
    const storage = memoryStorage();
    const store = createAlertStore(() => storage);
    store.update(() => [{ ...alert("a"), state: "new" }]);
    store.observe(quote(90, 1010));
    expect(store.observe(quote(105, 1000))).toEqual([]);
    expect(store.getSnapshot().alerts[0].state).toBe("cleared");
    expect(store.observe(quote(105, 1011))).toHaveLength(1);
  });
  it("같은 시각의 시세로도 새 알림의 기준을 정한다", () => {
    const storage = memoryStorage();
    const store = createAlertStore(() => storage);
    store.update(() => [alert("a")]);
    store.observe(quote(90, 1000));
    store.update((list) => [...list, { ...alert("b"), state: "new" }]);
    store.observe(quote(90, 1000));
    expect(store.getSnapshot().alerts.map((item) => item.state)).toEqual(["cleared", "cleared"]);
  });
  it("손상 안내를 사용자가 목록을 고칠 때까지 남긴다", () => {
    const storage = memoryStorage();
    storage.setItem(STORAGE_KEY, JSON.stringify([alert("a"), null]));
    const store = createAlertStore(() => storage);
    store.observe(quote(100));
    expect(store.getSnapshot()).toMatchObject({ problem: "corrupt", alerts: [{ state: "fired" }] });
    store.update(() => []);
    expect(store.getSnapshot().problem).toBeNull();
  });
  it("다른 탭이 추가한 알림을 덮어쓰지 않는다", () => {
    const storage = memoryStorage();
    const [first, second] = [createAlertStore(() => storage), createAlertStore(() => storage)];
    first.getSnapshot();
    second.update((list) => [...list, alert("b")]);
    first.update((list) => [...list, alert("a")]);
    expect(first.getSnapshot().alerts.map((item) => item.id)).toEqual(["b", "a"]);
  });
  it("저장하지 못해도 이번 화면에서는 동작한다", () => {
    const store = createAlertStore(() => {
      throw new Error("차단됨");
    });
    store.update((list) => [...list, alert("a")]);
    store.update((list) => [...list, alert("b")]);
    expect(store.getSnapshot()).toMatchObject({ problem: "unsaved", alerts: [{ id: "a" }, { id: "b" }] });
    expect(store.observe(quote(100))).toHaveLength(2);
  });
});
