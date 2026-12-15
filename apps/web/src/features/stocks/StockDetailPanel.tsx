"use client";

import type { MarketStatus } from "@stock/shared";
import { useEffect, useState } from "react";
import { getHealth, getStockDetail } from "@/lib/api";
import { subscribeQuotes } from "@/lib/quote-stream";
import { formatChange, formatMarketCap, formatNumber, formatRate, formatTime, getDirection } from "./format";
import { addLiveQuote, withLiveQuote, type LiveQuote } from "./quotes";
import styles from "./StockDetailPanel.module.css";
import { REFRESH_MS } from "./use-quotes";
import { useResource } from "./use-resource";
import { WatchButton } from "./WatchButton";

const MARKET_STATUS: Record<MarketStatus, string> = { PRE: "개장 전", OPEN: "장 중", CLOSED: "장 마감" };

export function StockDetailPanel({ code }: { code: string }) {
  return (
    <section aria-label="종목 상세" className={styles.panel}>
      <ServerStatus />
      {/* key로 종목마다 상태를 새로 만들어 이전 종목의 값이 남지 않게 한다. */}
      <StockDetailContent key={code} code={code} />
    </section>
  );
}

function ServerStatus() {
  const { data, error } = useResource("health", getHealth, REFRESH_MS);
  if (error) return <p className={styles.status}>장 상태를 확인할 수 없습니다.</p>;
  if (!data) return <p className={styles.status}>장 상태 확인 중…</p>;
  return (
    <p className={styles.status}>
      <span className={styles.badge} data-open={data.marketStatus === "OPEN"}>
        {MARKET_STATUS[data.marketStatus]}
      </span>
      {data.source === "mock" && <span className={styles.mockBadge}>가상 데이터 · 실제 시세가 아닙니다</span>}
    </p>
  );
}

function StockDetailContent({ code }: { code: string }) {
  const { data, error, loading, retry } = useResource(code, (signal) => getStockDetail(code, signal), REFRESH_MS);
  const [live, setLive] = useState<LiveQuote | null>(null);

  useEffect(() => subscribeQuotes([code], (quote) => setLive((current) => addLiveQuote(current, quote))), [code]);

  if (loading) {
    return (
      <p role="status" className={styles.message}>
        {code} 종목 정보를 불러오는 중…
      </p>
    );
  }
  if (!data) {
    return (
      <div role="alert" className={styles.message}>
        <p>
          {code} 종목 정보를 불러오지 못했습니다. {error}
        </p>
        <button type="button" className={styles.button} onClick={retry}>
          다시 시도
        </button>
      </div>
    );
  }

  const detail = withLiveQuote(data, live);
  const { quote } = detail;
  const stats = [
    ["시가", formatNumber(detail.open)],
    ["고가", formatNumber(detail.high)],
    ["저가", formatNumber(detail.low)],
    ["거래량", `${formatNumber(quote.volume)}주`],
    ["시가총액", formatMarketCap(detail.marketCap)],
    ["상한가", formatNumber(detail.upperLimit)],
    ["하한가", formatNumber(detail.lowerLimit)],
  ];

  return (
    <>
      <div className={styles.heading}>
        <div>
          <h2 className={styles.name}>{detail.name}</h2>
          <p className={styles.meta}>
            {detail.code} · {detail.market}
          </p>
        </div>
        <WatchButton stock={detail} />
      </div>
      <p className={styles.priceRow}>
        <strong className={styles.price}>
          {formatNumber(quote.price)}
          <span className={styles.unit}>원</span>
        </strong>
        <span className={styles.change} data-direction={getDirection(quote.change)}>
          {formatChange(quote.change)} ({formatRate(quote.changeRate)})
        </span>
        <span className={styles.meta}>{formatTime(quote.time)} 기준</span>
      </p>
      <dl className={styles.stats}>
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {error && (
        <p role="status" className={styles.notice}>
          최신 정보를 불러오지 못해 마지막으로 받은 값을 표시합니다. {error}
        </p>
      )}
    </>
  );
}
