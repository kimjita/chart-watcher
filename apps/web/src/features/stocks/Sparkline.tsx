"use client";

import type { Quote } from "@stock/shared";
import { getCandles } from "@/lib/api";
import { getDirection } from "./format";
import { dailyCloses, sparklinePath } from "./quotes";
import { REFRESH_MS } from "./use-quotes";
import { useResource } from "./use-resource";
import styles from "./Watchlist.module.css";

const DAYS = 30;
/** 일봉은 하루에 한 번 바뀌므로 가끔만 다시 조회한다. */
const CANDLE_REFRESH_MS = 30 * 60_000;
const WIDTH = 64;
const HEIGHT = 28;

/** 최근 일봉 종가 흐름. 선 색은 행에 표시된 전일 대비 방향을 따른다. */
export function Sparkline({ code, quote }: { code: string; quote?: Quote }) {
  const { data, error } = useResource(
    code,
    (signal) => getCandles(code, "1d", DAYS, signal),
    CANDLE_REFRESH_MS,
    // 종목마다 따로 조회하므로, 시세 제공처에 장애가 났을 때 호출이 몰리지 않게 천천히 다시 시도한다.
    REFRESH_MS,
  );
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
