export interface IndicatorSettings {
  ma: { enabled: boolean; periods: number[] };
  bollinger: { enabled: boolean; period: number; multiplier: number };
  rsi: { enabled: boolean; period: number };
  macd: { enabled: boolean; fast: number; slow: number; signal: number };
}

export type IndicatorKey = keyof IndicatorSettings;

export const STORAGE_KEY = "stock-monitor:indicators";
export const MAX_MA_LINES = 4;
/** 봉을 1000개까지만 조회하므로 선이 충분히 보이는 기간까지만 허용한다. */
export const MAX_PERIOD = 200;

export const DEFAULT_SETTINGS: IndicatorSettings = {
  ma: { enabled: true, periods: [5, 20, 60, 120] },
  bollinger: { enabled: false, period: 20, multiplier: 2 },
  rsi: { enabled: false, period: 14 },
  macd: { enabled: false, fast: 12, slow: 26, signal: 9 },
};

const isPeriod = (value: unknown, min = 2): value is number =>
  Number.isInteger(value) && (value as number) >= min && (value as number) <= MAX_PERIOD;

/** 지표별로 쓸 수 없는 값이면 이유를, 쓸 수 있으면 null을 반환한다. */
const CHECKS: { [K in IndicatorKey]: (value: IndicatorSettings[K]) => string | null } = {
  ma: ({ periods }) => {
    if (!Array.isArray(periods) || periods.length === 0) return "이동평균 기간을 하나 이상 입력하세요.";
    if (periods.length > MAX_MA_LINES) return `이동평균은 ${MAX_MA_LINES}개까지 쓸 수 있습니다.`;
    if (!periods.every((period) => isPeriod(period))) return `이동평균 기간은 2~${MAX_PERIOD} 사이의 정수로 입력하세요.`;
    return new Set(periods).size === periods.length ? null : "이동평균 기간이 서로 겹칩니다.";
  },
  bollinger: ({ period, multiplier }) => {
    if (!isPeriod(period)) return `볼린저 밴드 기간은 2~${MAX_PERIOD} 사이의 정수로 입력하세요.`;
    return typeof multiplier === "number" && multiplier >= 0.5 && multiplier <= 5
      ? null
      : "볼린저 밴드 배수는 0.5~5 사이로 입력하세요.";
  },
  rsi: ({ period }) => (isPeriod(period) ? null : `RSI 기간은 2~${MAX_PERIOD} 사이의 정수로 입력하세요.`),
  macd: ({ fast, slow, signal }) => {
    if (![fast, slow, signal].every((period) => isPeriod(period))) {
      return `MACD 기간은 2~${MAX_PERIOD} 사이의 정수로 입력하세요.`;
    }
    if (fast >= slow) return "MACD 단기 기간은 장기 기간보다 짧아야 합니다.";
    return slow + signal <= MAX_PERIOD ? null : `MACD 장기와 시그널 기간의 합은 ${MAX_PERIOD} 이하여야 합니다.`;
  },
};

export function checkSettings(settings: IndicatorSettings): string | null {
  return (
    CHECKS.ma(settings.ma) ??
    CHECKS.bollinger(settings.bollinger) ??
    CHECKS.rsi(settings.rsi) ??
    CHECKS.macd(settings.macd)
  );
}

/** 저장값에서 읽을 수 없는 지표만 기본값으로 되돌린다. */
export function parseSettings(raw: string | null): IndicatorSettings {
  let saved: Partial<Record<IndicatorKey, unknown>> | null = null;
  try {
    saved = raw ? JSON.parse(raw) : null;
  } catch {
    // 손상된 저장값은 기본값으로 대신한다.
  }
  const pick = <K extends IndicatorKey>(key: K): IndicatorSettings[K] => {
    const value = saved?.[key] as IndicatorSettings[K] | null | undefined;
    const usable = typeof value === "object" && value !== null && typeof value.enabled === "boolean" && !CHECKS[key](value);
    return usable ? value : DEFAULT_SETTINGS[key];
  };
  return { ma: pick("ma"), bollinger: pick("bollinger"), rsi: pick("rsi"), macd: pick("macd") };
}

export function createSettingsStore(getStorage: () => Pick<Storage, "getItem" | "setItem">) {
  const listeners = new Set<() => void>();
  let current: IndicatorSettings | null = null;

  function read(): IndicatorSettings {
    try {
      return parseSettings(getStorage().getItem(STORAGE_KEY));
    } catch {
      return DEFAULT_SETTINGS;
    }
  }
  function emit() {
    listeners.forEach((listener) => listener());
  }

  return {
    getSnapshot: (): IndicatorSettings => (current ??= read()),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    set(settings: IndicatorSettings) {
      current = settings;
      try {
        getStorage().setItem(STORAGE_KEY, JSON.stringify(settings));
      } catch {
        // 저장하지 못해도 이번 화면에서는 바뀐 설정을 쓴다.
      }
      emit();
    },
    reload() {
      current = null;
      emit();
    },
  };
}
