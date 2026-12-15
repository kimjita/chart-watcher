import type { Quote } from "@stock/shared";
import { observe, parseAlerts, type PriceAlert } from "./alerts";

export const STORAGE_KEY = "stock-monitor:alerts";

export interface AlertSnapshot {
  alerts: readonly PriceAlert[];
  /** 저장소에 쓰지 못해 새로고침하면 사라지는 상태 */
  unsaved: boolean;
}

/** getStorage는 저장소 접근이 막힌 브라우저에서 예외를 던질 수 있다. */
export function createAlertStore(getStorage: () => Pick<Storage, "getItem" | "setItem">) {
  const listeners = new Set<() => void>();
  let snapshot: AlertSnapshot | null = null;

  function read(): AlertSnapshot {
    try {
      return { alerts: parseAlerts(getStorage().getItem(STORAGE_KEY)), unsaved: false };
    } catch {
      return { alerts: [], unsaved: true };
    }
  }
  const getSnapshot = () => (snapshot ??= read());
  const emit = () => listeners.forEach((listener) => listener());

  function write(alerts: readonly PriceAlert[]) {
    let unsaved = false;
    try {
      getStorage().setItem(STORAGE_KEY, JSON.stringify(alerts));
    } catch {
      unsaved = true;
    }
    snapshot = { alerts, unsaved };
    emit();
  }
  /** 다른 탭이 방금 바꾼 내용을 덮어쓰지 않도록 쓰기 직전에 저장값을 다시 읽는다. */
  const latest = () => (getSnapshot().unsaved ? getSnapshot() : read()).alerts;

  return {
    getSnapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    update: (edit: (alerts: readonly PriceAlert[]) => PriceAlert[]) => write(edit(latest())),
    /** 시세를 반영하고 이번에 조건에 도달한 알림을 돌려준다. */
    observe(quote: Quote): PriceAlert[] {
      const { alerts } = getSnapshot();
      if (observe(alerts, quote).alerts === alerts) return [];
      const result = observe(latest(), quote);
      write(result.alerts);
      return result.fired;
    },
    reload() {
      snapshot = null;
      emit();
    },
  };
}
