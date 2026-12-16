import type { Quote } from "@stock/shared";
import { observe, parseAlerts, type PriceAlert } from "./alerts";

export const STORAGE_KEY = "stock-monitor:alerts";

export interface AlertSnapshot {
  alerts: readonly PriceAlert[];
  /** corrupt: 저장값 일부를 읽지 못함, unsaved: 저장소에 쓰지 못함 */
  problem: "corrupt" | "unsaved" | null;
}

/** getStorage는 저장소 접근이 막힌 브라우저에서 예외를 던질 수 있다. */
export function createAlertStore(getStorage: () => Pick<Storage, "getItem" | "setItem">) {
  const listeners = new Set<() => void>();
  let snapshot: AlertSnapshot | null = null;
  /** 종목별로 마지막에 반영한 시세의 시각 */
  const lastTimes = new Map<string, number>();

  function read(): AlertSnapshot {
    try {
      const { alerts, corrupt } = parseAlerts(getStorage().getItem(STORAGE_KEY));
      return { alerts, problem: corrupt ? "corrupt" : null };
    } catch {
      return { alerts: [], problem: "unsaved" };
    }
  }
  const getSnapshot = () => (snapshot ??= read());
  const emit = () => listeners.forEach((listener) => listener());

  function write(alerts: readonly PriceAlert[], problem: AlertSnapshot["problem"] = null) {
    try {
      getStorage().setItem(STORAGE_KEY, JSON.stringify(alerts));
    } catch {
      problem = "unsaved";
    }
    snapshot = { alerts, problem };
    emit();
  }
  /** 다른 탭이 방금 바꾼 내용을 덮어쓰지 않도록 쓰기 직전에 저장값을 다시 읽는다. */
  const latest = () => (getSnapshot().problem === "unsaved" ? getSnapshot() : read()).alerts;

  return {
    getSnapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    update: (edit: (alerts: readonly PriceAlert[]) => PriceAlert[]) => write(edit(latest())),
    /** 시세를 반영하고 이번에 조건에 도달한 알림을 돌려준다. 실시간 시세보다 늦게 도착한 이전 시세는 무시한다. */
    observe(quote: Quote): PriceAlert[] {
      if (quote.time < (lastTimes.get(quote.code) ?? quote.time)) return [];
      lastTimes.set(quote.code, quote.time);
      const { alerts, problem } = getSnapshot();
      if (observe(alerts, quote).alerts === alerts) return [];
      const result = observe(latest(), quote);
      // 손상 안내는 사용자가 목록을 고칠 때까지 남긴다.
      write(result.alerts, problem);
      return result.fired;
    },
    reload() {
      snapshot = null;
      emit();
    },
  };
}
