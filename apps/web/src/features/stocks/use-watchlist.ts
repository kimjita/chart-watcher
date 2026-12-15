import { useSyncExternalStore } from "react";
import { createWatchlistStore, STORAGE_KEY, type WatchlistSnapshot } from "./watchlist-store";

/** 상세 패널과 목록이 함께 쓰는 저장소 */
export const watchlistStore = createWatchlistStore(() => window.localStorage);

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    // localStorage.clear()는 key가 null이다.
    if (event.key === STORAGE_KEY || event.key === null) watchlistStore.reload();
  });
}

/** 서버 렌더링과 hydration 중에는 저장값을 알 수 없으므로 null을 반환한다. */
export function useWatchlist(): WatchlistSnapshot | null {
  return useSyncExternalStore<WatchlistSnapshot | null>(watchlistStore.subscribe, watchlistStore.getSnapshot, () => null);
}
