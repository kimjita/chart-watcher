import { describe, expect, it, vi } from "vitest";
import { checkSettings, createSettingsStore, DEFAULT_SETTINGS, parseSettings, STORAGE_KEY } from "./indicator-settings";

const withMacd = (fast: number, slow: number, signal = 9) => ({
  ...DEFAULT_SETTINGS,
  macd: { enabled: true, fast, slow, signal },
});

describe("checkSettings", () => {
  it("기본값은 유효하다", () => expect(checkSettings(DEFAULT_SETTINGS)).toBeNull());

  it.each([[[]], [[5, 5]], [[1]], [[2.5]], [[201]], [[NaN]]])("이동평균 기간 %j를 거절한다", (periods) => {
    expect(checkSettings({ ...DEFAULT_SETTINGS, ma: { enabled: true, periods } })).not.toBeNull();
  });
  it("MACD 단기는 장기보다 짧아야 한다", () => {
    expect(checkSettings(withMacd(26, 12))).not.toBeNull();
    expect(checkSettings(withMacd(5, 10))).toBeNull();
  });
});

describe("parseSettings", () => {
  it.each([null, "", "{깨짐", "null", "3", "[]"])("%j이면 기본값을 쓴다", (raw) => {
    expect(parseSettings(raw)).toEqual(DEFAULT_SETTINGS);
  });
  it("손상된 지표만 기본값으로 되돌린다", () => {
    const rsi = { enabled: true, period: 9 };
    const parsed = parseSettings(JSON.stringify({ ma: { enabled: true, periods: "5" }, rsi, macd: null }));
    expect(parsed).toEqual({ ...DEFAULT_SETTINGS, rsi });
  });
});

describe("createSettingsStore", () => {
  it("저장하고 구독자에게 알린다", () => {
    const data = new Map<string, string>();
    const storage = { getItem: (key: string) => data.get(key) ?? null, setItem: (key: string, value: string) => void data.set(key, value) };
    const store = createSettingsStore(() => storage);
    const listener = vi.fn();
    store.subscribe(listener);
    store.set(withMacd(5, 10));
    expect(listener).toHaveBeenCalledOnce();
    expect(data.has(STORAGE_KEY)).toBe(true);
    expect(createSettingsStore(() => storage).getSnapshot()).toEqual(withMacd(5, 10));
  });
  it("저장소를 쓸 수 없어도 설정은 바뀐다", () => {
    const store = createSettingsStore(() => {
      throw new Error("차단됨");
    });
    expect(store.getSnapshot()).toEqual(DEFAULT_SETTINGS);
    store.set(withMacd(5, 10));
    expect(store.getSnapshot()).toEqual(withMacd(5, 10));
  });
});
