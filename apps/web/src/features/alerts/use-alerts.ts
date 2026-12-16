import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import type { Quote } from "@stock/shared";
import { useResource } from "@/features/stocks/use-resource";
import { REFRESH_MS } from "@/features/stocks/use-quotes";
import { getQuotes } from "@/lib/api";
import { subscribeQuotes } from "@/lib/quote-stream";
import { codesToCheck, type PriceAlert } from "./alerts";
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
  const { active, unchecked } = codesToCheck(alerts);
  const key = active.join(",");
  const handle = (quote: Quote) => alertStore.observe(quote).forEach(onFire);
  const handleLive = useEffectEvent(handle);

  useEffect(() => {
    if (!key) return;
    return subscribeQuotes(key.split(","), (quote) => handleLive(quote));
  }, [key]);

  const regular = useQuoteCheck(active, handle);
  // 등록하거나 다시 켠 알림은 다음 조회를 기다리지 않고 지금 시세로 기준을 정한다.
  const first = useQuoteCheck(unchecked, handle);

  return {
    error: regular.error ?? first.error,
    /** 조회했지만 시세가 없는 종목(상장폐지 등) */
    missing: regular.data ? active.filter((code) => !regular.data?.includes(code)) : [],
  };
}

/**
 * 시세를 조회해 도착한 순간에 한 번만 handle로 넘기고, 시세가 있는 종목 코드를 돌려준다.
 * useResource가 보관하는 결과는 예전 시세일 수 있으므로 알림 판단에 쓰지 않는다.
 */
function useQuoteCheck(codes: string[], handle: (quote: Quote) => void) {
  return useResource(
    codes.join(",") || null,
    async (signal) => {
      const quotes = await getQuotes(codes, signal);
      quotes.forEach(handle);
      return quotes.map((quote) => quote.code);
    },
    REFRESH_MS,
  );
}
