import type { Quote, Stock } from "@stock/shared";
import { kstDay } from "../stocks/quotes";
import { isStock } from "../stocks/watchlist-store";

export const ALERT_KINDS = ["priceAbove", "priceBelow", "rateUp", "rateDown"] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export interface AlertCondition {
  kind: AlertKind;
  /** 가격은 원, 등락률은 방향과 관계없이 양수인 % */
  value: number;
}

/**
 * new: 아직 시세를 확인하지 않음
 * cleared: 조건을 벗어난 것을 확인함. 조건에 도달하면 알린다.
 * met: 등록할 때 이미 조건을 만족함. 벗어나면 cleared가 된다. 등락률은 날마다 새로 계산되므로 다음 거래일에도 만족하면 알린다.
 * fired: 알림을 보냄. 다시 켜기 전까지 감시하지 않는다.
 */
export type AlertState = "new" | "cleared" | "met" | "fired";

export interface PriceAlert extends AlertCondition {
  id: string;
  stock: Stock;
  state: AlertState;
  /** 알림을 보낸 시점의 시세 */
  firedQuote?: Pick<Quote, "price" | "changeRate" | "time">;
  /** 등락률 알림을 마지막으로 판단한 시세의 KST 날짜. 이 값이 없던 때 저장된 알림에는 없다. */
  checkedDay?: number;
}

export const MAX_ALERTS = 50;
const MAX_PRICE = 100_000_000;
/** 국내 주식의 하루 가격제한폭 */
const MAX_RATE = 30;

export const isPriceKind = (kind: AlertKind) => kind === "priceAbove" || kind === "priceBelow";

export function isMet({ kind, value }: AlertCondition, quote: Pick<Quote, "price" | "changeRate">): boolean {
  switch (kind) {
    case "priceAbove":
      return quote.price >= value;
    case "priceBelow":
      return quote.price <= value;
    case "rateUp":
      return quote.changeRate >= value;
    case "rateDown":
      return quote.changeRate <= -value;
  }
}

export function describeCondition({ kind, value }: AlertCondition): string {
  const text = value.toLocaleString("ko-KR");
  switch (kind) {
    case "priceAbove":
      return `${text}원 이상`;
    case "priceBelow":
      return `${text}원 이하`;
    case "rateUp":
      return `${text}% 이상 상승`;
    case "rateDown":
      return `${text}% 이상 하락`;
  }
}

/** 쓸 수 없는 값이면 이유를, 쓸 수 있으면 null을 반환한다. */
export function checkCondition({ kind, value }: AlertCondition): string | null {
  if (isPriceKind(kind)) {
    return Number.isInteger(value) && value > 0 && value <= MAX_PRICE ? null : "목표가는 1원부터 1억 원까지 정수로 입력하세요.";
  }
  return value >= 0.1 && value <= MAX_RATE ? null : `등락률은 0.1~${MAX_RATE} 사이로 입력하세요.`;
}

export function checkNewAlert(alerts: readonly PriceAlert[], code: string, condition: AlertCondition): string | null {
  const invalid = checkCondition(condition);
  if (invalid) return invalid;
  const same = alerts.some(
    (alert) => alert.stock.code === code && alert.kind === condition.kind && alert.value === condition.value,
  );
  if (same) return "같은 조건의 알림이 이미 있습니다.";
  return alerts.length >= MAX_ALERTS ? `알림은 ${MAX_ALERTS}개까지 만들 수 있습니다.` : null;
}

export const rearm = (alerts: readonly PriceAlert[], id: string): PriceAlert[] =>
  alerts.map((alert) => (alert.id === id ? { ...alert, state: "new", firedQuote: undefined, checkedDay: undefined } : alert));

/** 시세가 필요한 종목 코드. unchecked는 아직 기준 상태가 없어 바로 조회해야 하는 알림의 종목이다. */
export function codesToCheck(alerts: readonly PriceAlert[]): { active: string[]; unchecked: string[] } {
  const codes = (list: readonly PriceAlert[]) => [...new Set(list.map((alert) => alert.stock.code))].sort();
  return {
    active: codes(alerts.filter((alert) => alert.state !== "fired")),
    unchecked: codes(alerts.filter((alert) => alert.state === "new")),
  };
}

function observeOne(alert: PriceAlert, quote: Quote): PriceAlert {
  const { state } = alert;
  if (alert.stock.code !== quote.code || state === "fired") return alert;

  const checkedDay = isPriceKind(alert.kind) ? undefined : kstDay(quote.time);
  let isBaseline = state === "new";
  let isNewDay = false;
  if (checkedDay !== undefined && !isBaseline) {
    if (alert.checkedDay === undefined) isBaseline = true;
    else if (checkedDay < alert.checkedDay) return alert;
    else isNewDay = checkedDay > alert.checkedDay;
  }

  const met = isMet(alert, quote);
  if (met && !isBaseline && (state === "cleared" || isNewDay)) {
    const { price, changeRate, time } = quote;
    return { ...alert, state: "fired", firedQuote: { price, changeRate, time }, checkedDay };
  }
  const next: AlertState = met ? "met" : "cleared";
  return next === state && checkedDay === alert.checkedDay ? alert : { ...alert, state: next, checkedDay };
}

/** 시세 하나를 모든 알림에 반영한다. 바뀐 것이 없으면 alerts를 그대로 돌려준다. */
export function observe(alerts: readonly PriceAlert[], quote: Quote): { alerts: readonly PriceAlert[]; fired: PriceAlert[] } {
  const next = alerts.map((alert) => observeOne(alert, quote));
  const changed = next.filter((alert, index) => alert !== alerts[index]);
  return { alerts: changed.length > 0 ? next : alerts, fired: changed.filter((alert) => alert.state === "fired") };
}

// ---- 저장값 해석 ----

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;
const STATES: readonly unknown[] = ["new", "cleared", "met", "fired"] satisfies AlertState[];

function isAlert(value: unknown): value is PriceAlert {
  if (!isRecord(value)) return false;
  const { firedQuote } = value;
  return (
    typeof value.id === "string" &&
    isStock(value.stock) &&
    (ALERT_KINDS as readonly unknown[]).includes(value.kind) &&
    typeof value.value === "number" &&
    checkCondition(value as unknown as AlertCondition) === null &&
    STATES.includes(value.state) &&
    (value.checkedDay === undefined || Number.isInteger(value.checkedDay)) &&
    (value.state !== "fired" ||
      (isRecord(firedQuote) &&
        [firedQuote.price, firedQuote.changeRate, firedQuote.time].every((item) => typeof item === "number")))
  );
}

/** 손상된 저장값에서는 읽을 수 있는 알림만 살린다. */
export function parseAlerts(raw: string | null): { alerts: PriceAlert[]; corrupt: boolean } {
  let saved: unknown;
  try {
    saved = JSON.parse(raw ?? "[]");
  } catch {
    return { alerts: [], corrupt: true };
  }
  if (!Array.isArray(saved)) return { alerts: [], corrupt: true };
  const ids = new Set<string>();
  const alerts = saved.filter((item): item is PriceAlert => {
    if (!isAlert(item) || ids.has(item.id)) return false;
    ids.add(item.id);
    return true;
  });
  return { alerts, corrupt: alerts.length < saved.length };
}
