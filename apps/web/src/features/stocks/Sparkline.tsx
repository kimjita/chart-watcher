"use client";

import type { Quote } from "@stock/shared";
import { getCandles } from "@/lib/api";
import { getDirection } from "./format";
import { dailyCloses, sparklinePath } from "./quotes";
import { useResource } from "./use-resource";
import styles from "./Watchlist.module.css";

const DAYS = 30;
const WIDTH = 64;
const HEIGHT = 28;

/** 최근 일봉 종가 흐름. 선 색은 행에 표시된 전일 대비 방향을 따른다. */
export function Sparkline({ code, quote }: { code: string; quote?: Quote }) {
  const { data, error } = useResource(code, (signal) => getCandles(code, "1d", DAYS, signal));
  const path = data ? sparklinePath(dailyCloses(data, quote).slice(-DAYS), WIDTH, HEIGHT) : "";

  if (!path) {
    return (
      <span className={styles.sparkline} title={error ?? (data ? "일봉 데이터가 부족합니다." : undefined)}>
        {error || data ? "–" : ""}
      </span>
    );
  }
  return (
    <svg
      className={styles.sparkline}
      data-direction={getDirection(quote?.change ?? 0)}
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}
