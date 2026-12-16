import type { Quote } from "@stock/shared";
import { describe, expect, it } from "vitest";
import { checkNewAlert, codesToCheck, isMet, observe, parseAlerts, rearm, type AlertKind, type PriceAlert } from "./alerts";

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

describe("등락률 알림의 날짜", () => {
  const time = (text: string) => Date.parse(`${text}+09:00`) / 1000;
  const [DAY1, DAY2] = [time("2026-12-15T15:30:00"), time("2026-12-16T15:30:00")];
  const at = (changeRate: number, quoteTime: number) => ({ ...quote(1000, changeRate), time: quoteTime });
  /** 시세를 차례로 반영하며 시세마다 바뀐 상태를 모은다. */
  function states(start: PriceAlert, quotes: Quote[]) {
    let alerts: readonly PriceAlert[] = [start];
    return quotes.map((item) => {
      alerts = observe(alerts, item).alerts;
      // 저장했다가 다시 읽어도 판단이 이어져야 한다.
      alerts = parseAlerts(JSON.stringify(alerts)).alerts;
      return alerts[0].state;
    });
  }
  const up = alert({ kind: "rateUp", value: 5 });
  const down = alert({ kind: "rateDown", value: 5 });

  it("이미 도달한 조건을 다음 거래일에도 만족하면 알린다", () => {
    expect(states(up, [at(6, DAY1), at(6, DAY1), at(7, DAY2)])).toEqual(["met", "met", "fired"]);
    expect(states(down, [at(-6, DAY1), at(-7, DAY2)])).toEqual(["met", "fired"]);
  });
  it("날짜는 KST 자정에 바뀐다", () => {
    const [before, after] = [time("2026-12-15T23:59:59"), time("2026-12-16T00:00:00")];
    expect(states(up, [at(6, DAY1), at(6, before), at(6, after)])).toEqual(["met", "met", "fired"]);
  });
  it("같은 날에는 벗어난 뒤 다시 도달해야 알린다", () => {
    expect(states(up, [at(6, DAY1 - 9), at(7, DAY1 - 6), at(4, DAY1 - 3), at(5, DAY1)])).toEqual(["met", "met", "cleared", "fired"]);
  });
  it("다음 거래일에 벗어나 있으면 다시 감시한다", () => {
    expect(states(up, [at(6, DAY1), at(1, DAY2), at(5, DAY2)])).toEqual(["met", "cleared", "fired"]);
  });
  it("이전 날짜의 시세는 날짜가 바뀐 것으로 보지 않는다", () => {
    expect(states(up, [at(6, DAY2), at(7, DAY1), at(7, DAY2)])).toEqual(["met", "met", "met"]);
    expect(states(up, [at(1, DAY2), at(7, DAY1), at(1, DAY2)])).toEqual(["cleared", "cleared", "cleared"]);
  });
  it.each(["met", "cleared"] as const)("날짜 없이 저장된 %s 알림은 첫 시세로 기준만 정한다", (state) => {
    expect(states({ ...up, state }, [at(6, DAY1), at(6, DAY2)])).toEqual(["met", "fired"]);
  });
  it("다시 켠 알림은 날짜가 바뀌어도 첫 시세로 기준만 정한다", () => {
    const fired = observe([{ ...up, state: "cleared", checkedDay: 1 }], at(6, DAY1)).alerts;
    expect(fired[0].state).toBe("fired");
    expect(states(fired[0], [at(6, DAY2)])).toEqual(["fired"]);
    expect(states(rearm(fired, "a")[0], [at(6, DAY2)])).toEqual(["met"]);
  });
  it("목표가 알림은 날짜가 바뀌어도 규칙이 같다", () => {
    expect(states(alert({ value: 900 }), [at(0, DAY1), at(0, DAY2)])).toEqual(["met", "met"]);
  });
});

describe("codesToCheck", () => {
  it("울린 알림을 빼고, 기준이 없는 알림의 종목을 따로 고른다", () => {
    const on = (code: string, state: PriceAlert["state"]) => alert({ state, stock: { code, name: code, market: "KOSPI" } });
    expect(codesToCheck([on("000660", "new"), on("005930", "cleared"), on("005930", "new"), on("035420", "fired")])).toEqual({
      active: ["000660", "005930"],
      unchecked: ["000660", "005930"],
    });
    expect(codesToCheck([on("005930", "met")])).toEqual({ active: ["005930"], unchecked: [] });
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
  it("저장값이 없으면 빈 목록이다", () => expect(parseAlerts(null)).toEqual({ alerts: [], corrupt: false }));
  it.each(["{깨짐", "null", "{}"])("%j이면 빈 목록과 손상 여부를 돌려준다", (raw) =>
    expect(parseAlerts(raw)).toEqual({ alerts: [], corrupt: true }));
  it("읽을 수 있는 알림만 살린다", () => {
    const broken = [
      null,
      alert({ value: -1 }),
      alert({ kind: "x" as AlertKind }),
      alert({ state: "fired" }),
      { ...alert(), stock: null },
      alert({ stock: { code: "5930", name: "형식이 틀린 코드", market: "KOSPI" } }),
      { ...alert(), checkedDay: "오늘" },
    ];
    expect(parseAlerts(JSON.stringify([...broken, alert()]))).toEqual({ alerts: [alert()], corrupt: true });
  });
  it("id가 겹치면 첫 알림만 남긴다", () => {
    expect(parseAlerts(JSON.stringify([alert(), alert({ value: 200 })]))).toEqual({ alerts: [alert()], corrupt: true });
  });
});
