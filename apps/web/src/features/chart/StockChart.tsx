"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { CANDLE_INTERVALS, type Candle, type CandleInterval } from "@stock/shared";
import { useHealth } from "@/features/stocks/use-health";
import { startCandleFeed } from "./candle-feed";
import { formatCandleTime } from "./candle-time";
import { createChartView, type ChartType, type ChartView, type Focus } from "./chart-view";
import { IndicatorControls } from "./IndicatorControls";
import { indicatorStore, useIndicatorSettings } from "./use-indicator-settings";
import styles from "./StockChart.module.css";

const INTERVAL_LABELS: Record<CandleInterval, string> = {
  "1m": "1분",
  "5m": "5분",
  "30m": "30분",
  "1d": "일",
  "1w": "주",
  "1M": "월",
};
/** 서버가 제공하는 주기를 알기 전에는 어느 제공처에나 있는 주기만 보여 준다. */
const COMMON_INTERVALS: CandleInterval[] = ["1d", "1w", "1M"];
const CHART_TYPES: { value: ChartType; label: string }[] = [
  { value: "candle", label: "캔들" },
  { value: "line", label: "라인" },
];

type LoadResult = { key: string; status: "ready" | "empty" } | { key: string; status: "error"; message: string };

function errorMessage(error: unknown): string {
  // fetch는 서버에 연결하지 못하면 브라우저 언어의 TypeError를 던진다.
  if (error instanceof TypeError) return "시세 서버에 연결할 수 없습니다.";
  return error instanceof Error ? error.message : "알 수 없는 오류가 발생했습니다.";
}

export function StockChart({ code }: { code: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<ChartView | null>(null);
  const [interval, setCandleInterval] = useState<CandleInterval>("1d");
  const [type, setType] = useState<ChartType>("candle");
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<LoadResult | null>(null);
  const [focused, setFocused] = useState<Focus | null>(null);
  const available = useHealth().data?.intervals ?? COMMON_INTERVALS;
  const indicators = useIndicatorSettings();
  const lowerPanes = Number(indicators.rsi.enabled) + Number(indicators.macd.enabled);

  // 현재 요청의 결과가 아니면 아직 불러오는 중으로 본다.
  const key = `${code}/${interval}/${attempt}`;
  const current = result?.key === key ? result : null;

  useEffect(() => {
    if (!containerRef.current) return;
    const view = createChartView(containerRef.current, setFocused);
    viewRef.current = view;
    return () => {
      viewRef.current = null;
      view.destroy();
    };
  }, []);

  useEffect(() => {
    viewRef.current?.setType(type);
  }, [type]);

  useEffect(() => {
    viewRef.current?.setIndicators(indicators);
  }, [indicators]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.setCandles([], true);
    view.setInterval(interval);

    const feed = startCandleFeed({
      code,
      interval,
      onSnapshot(candles, initial) {
        view.setCandles(candles, initial);
        setResult({ key, status: candles.length > 0 ? "ready" : "empty" });
      },
      onUpdate: view.updateCandle,
      onError: (error) => setResult({ key, status: "error", message: errorMessage(error) }),
    });
    // 절전이나 백그라운드에 있는 동안 놓친 시세를 다시 맞춘다.
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") feed.refresh();
    };
    document.addEventListener("visibilitychange", refreshIfVisible);
    return () => {
      document.removeEventListener("visibilitychange", refreshIfVisible);
      feed.stop();
    };
  }, [code, interval, key]);

  return (
    <section className={styles.panel} aria-label="시세 차트">
      <div className={styles.toolbar}>
        <div className={styles.group} role="group" aria-label="봉 주기">
          {CANDLE_INTERVALS.filter((value) => available.includes(value)).map((value) => (
            <button key={value} type="button" aria-pressed={value === interval} onClick={() => setCandleInterval(value)}>
              {INTERVAL_LABELS[value]}
            </button>
          ))}
        </div>
        <div className={styles.group} role="group" aria-label="차트 종류">
          {CHART_TYPES.map(({ value, label }) => (
            <button key={value} type="button" aria-pressed={value === type} onClick={() => setType(value)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      <IndicatorControls settings={indicators} onChange={indicatorStore.set} />

      <div className={styles.legend}>
        {current?.status === "ready" && focused && <Legend candle={focused.candle} interval={interval} />}
      </div>
      {indicators.ma.enabled || indicators.bollinger.enabled || lowerPanes > 0 ? (
        <dl className={styles.indicators} aria-label="지표 값">
          {current?.status === "ready" &&
            focused?.indicators.map(({ id, label, color, text }) => (
              <div key={id}>
                <dt style={{ color }}>{label}</dt>
                <dd>{text}</dd>
              </div>
            ))}
        </dl>
      ) : null}

      <div className={styles.chartArea} style={{ "--lower-panes": lowerPanes } as CSSProperties}>
        <div ref={containerRef} className={styles.chart} />
        {current?.status !== "ready" && (
          <div className={styles.overlay}>
            {!current && <p role="status">차트를 불러오는 중입니다.</p>}
            {current?.status === "empty" && <p role="status">표시할 차트 데이터가 없습니다.</p>}
            {current?.status === "error" && <p role="alert">차트를 불러오지 못했습니다. {current.message}</p>}
            {current && (
              <button type="button" onClick={() => setAttempt((count) => count + 1)}>
                다시 시도
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

function Legend({ candle, interval }: { candle: Candle; interval: CandleInterval }) {
  const values = [
    ["시가", candle.open],
    ["고가", candle.high],
    ["저가", candle.low],
    ["종가", candle.close],
    ["거래량", candle.volume],
  ] as const;
  return (
    <>
      <span>{formatCandleTime(candle.time, interval)}</span>
      <dl className={candle.close >= candle.open ? styles.up : styles.down}>
        {values.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value.toLocaleString("ko-KR")}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}
