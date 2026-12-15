import { useSyncExternalStore } from "react";
import { createSettingsStore, DEFAULT_SETTINGS, STORAGE_KEY } from "./indicator-settings";

export const indicatorStore = createSettingsStore(() => window.localStorage);

if (typeof window !== "undefined") {
  window.addEventListener("storage", (event) => {
    if (event.key === STORAGE_KEY || event.key === null) indicatorStore.reload();
  });
}

export function useIndicatorSettings() {
  return useSyncExternalStore(indicatorStore.subscribe, indicatorStore.getSnapshot, () => DEFAULT_SETTINGS);
}
