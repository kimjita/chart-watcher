"use client";

import { useState } from "react";
import { AlertPanel } from "@/features/alerts/AlertPanel";
import { StockChart } from "@/features/chart/StockChart";
import { StockDetailPanel } from "@/features/stocks/StockDetailPanel";
import { StockSearch } from "@/features/stocks/StockSearch";
import { Watchlist } from "@/features/stocks/Watchlist";
import styles from "./page.module.css";

export default function Home() {
  const [code, setCode] = useState("005930");

  return (
    <>
      <header className={styles.header}>
        <h1>주식 차트 모니터</h1>
        <div className={styles.search}>
          <StockSearch onSelect={setCode} />
        </div>
      </header>
      <div className={styles.layout}>
        <aside className={styles.side}>
          <Watchlist selectedCode={code} onSelect={setCode} />
          <AlertPanel selectedCode={code} onSelect={setCode} />
        </aside>
        <main className={styles.main}>
          <StockDetailPanel code={code} />
          <StockChart code={code} />
        </main>
      </div>
    </>
  );
}
