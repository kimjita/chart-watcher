import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import type { Quote } from "@stock/shared";
import { useResource } from "@/features/stocks/use-resource";
import { REFRESH_MS } from "@/features/stocks/use-quotes";
import { getQuotes } from "@/lib/api";
import { subscribeQuotes } from "@/lib/quote-stream";
import type { PriceAlert } from "./alerts";
import { createAlertStore, STORAGE_KEY, type AlertSnapshot } from "./alert-store";

export const alertStore = createAlertStore(() => window.localStorage);

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY || event.key === null) alertStore.reload();
  });
}

/** 서버 렌더링과 hydration 중에는 저장값을 알 수 없으므로 null을 반환한다. */
export function useAlerts() {
  return useSyncExternalStore<AlertSnapshot | null>(alertStore.subscribe, alertStore.getSnapshot, () => null);
}

/** 켜진 알림의 종목 시세를 감시한다. 실시간 연결이 끊긴 동안은 주기적인 조회로 확인한다. */
export function useAlertMonitor(alerts: readonly PriceAlert[], onFire: (alert: PriceAlert) => void) {
  const active = alerts.filter((alert) => alert.state !== "fired").map((alert) => alert.stock.code);
  const key = [...new Set(active)].sort().join(",");
  const handle = useEffectEvent((quote: Quote) => alertStore.observe(quote).forEach(onFire));

  useEffect(() => {
    if (!key) return;
    return subscribeQuotes(key.split(","), (quote) => handle(quote));
  }, [key]);

  const { data, error } = useResource(key || null, (signal) => getQuotes(key.split(","), signal), REFRESH_MS);
  useEffect(() => data?.forEach((quote) => handle(quote)), [data]);

  return { error };
}
