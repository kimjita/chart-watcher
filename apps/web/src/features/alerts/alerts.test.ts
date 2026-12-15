import type { Quote } from "@stock/shared";
import { describe, expect, it } from "vitest";
import { checkNewAlert, isMet, observe, parseAlerts, rearm, type AlertKind, type PriceAlert } from "./alerts";

const alert = (over: Partial<PriceAlert> = {}): PriceAlert => ({
  id: "a",
  stock: { code: "005930", name: "삼성전자", market: "KOSPI" },
  kind: "priceAbove",
  value: 100,
  state: "new",
  ...over,
});
const quote = (price: number, changeRate = 0, code = "005930"): Quote => ({ code, price, change: 0, changeRate, volume: 1, time: 1 });

/** 시세를 차례로 반영하며 알림이 울린 가격을 모은다. */
function run(start: PriceAlert, prices: number[]) {
  let alerts: readonly PriceAlert[] = [start];
  const firedAt: number[] = [];
  for (const price of prices) {
    const result = observe(alerts, quote(price));
    alerts = result.alerts;
    if (result.fired.length) firedAt.push(price);
  }
  return { alert: alerts[0], firedAt };
}

describe("isMet", () => {
  it.each<[AlertKind, number, number, number, boolean]>([
    ["priceAbove", 100, 100, 0, true],
    ["priceAbove", 100, 99, 0, false],
    ["priceBelow", 100, 100, 0, true],
    ["priceBelow", 100, 101, 0, false],
    ["rateUp", 5, 1, 5, true],
    ["rateUp", 5, 1, -6, false],
    ["rateDown", 5, 1, -5, true],
    ["rateDown", 5, 1, 6, false],
  ])("%s %d: 가격 %d, 등락률 %d → %s", (kind, value, price, rate, expected) => {
    expect(isMet({ kind, value }, quote(price, rate))).toBe(expected);
  });
});

describe("observe", () => {
  it("조건에 도달하면 한 번만 알린다", () => {
    const { alert: result, firedAt } = run(alert(), [90, 99, 100, 110, 90, 100]);
    expect(firedAt).toEqual([100]);
    expect(result).toMatchObject({ state: "fired", firedQuote: { price: 100 } });
  });
  it("등록할 때 이미 만족했으면 벗어났다가 다시 도달할 때 알린다", () => {
    expect(run(alert(), [120, 130]).alert.state).toBe("met");
    expect(run(alert(), [120, 130, 99, 105]).firedAt).toEqual([105]);
  });
  it("감시하던 알림은 첫 시세가 조건을 넘었어도 알린다", () => {
    expect(run(alert({ state: "cleared" }), [150]).firedAt).toEqual([150]);
  });
  it("다른 종목이거나 상태가 그대로면 같은 배열을 돌려준다", () => {
    const alerts = [alert({ state: "cleared" })];
    expect(observe(alerts, quote(500, 0, "000660")).alerts).toBe(alerts);
    expect(observe(alerts, quote(90)).alerts).toBe(alerts);
  });
  it("다시 켜면 새로 감시한다", () => {
    const fired = run(alert(), [90, 100]).alert;
    const [again] = rearm([fired], "a");
    expect(run(again, [100, 90, 101]).firedAt).toEqual([101]);
  });
});

describe("checkNewAlert", () => {
  it.each<[AlertKind, number]>([
    ["priceAbove", 0],
    ["priceAbove", 10.5],
    ["priceBelow", NaN],
    ["rateUp", 0],
    ["rateDown", -5],
    ["rateUp", 31],
  ])("%s %d를 거절한다", (kind, value) => expect(checkNewAlert([], "005930", { kind, value })).not.toBeNull());

  it("같은 종목의 같은 조건만 중복으로 본다", () => {
    const same = { kind: "priceAbove", value: 100 } as const;
    expect(checkNewAlert([alert()], "005930", same)).not.toBeNull();
    expect(checkNewAlert([alert()], "000660", same)).toBeNull();
  });
});

describe("parseAlerts", () => {
  it.each([null, "{깨짐", "null", "{}"])("%j이면 빈 목록이다", (raw) => expect(parseAlerts(raw)).toEqual([]));
  it("읽을 수 있는 알림만 살린다", () => {
    const broken = [null, alert({ value: -1 }), alert({ kind: "x" as AlertKind }), alert({ state: "fired" }), { ...alert(), stock: null }];
    expect(parseAlerts(JSON.stringify([...broken, alert()]))).toEqual([alert()]);
  });
});
