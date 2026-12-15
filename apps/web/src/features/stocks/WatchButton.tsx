"use client";

import type { Stock } from "@stock/shared";
import { useId, useRef, useState } from "react";
import styles from "./StockDetailPanel.module.css";
import { useWatchlist, watchlistStore } from "./use-watchlist";
import { addStock, addToFirstGroup, hasStock, removeStock } from "./watchlist-store";

/** 그룹이 하나면 바로 추가/제거하고, 여러 개면 그룹을 고르게 한다. */
export function WatchButton({ stock }: { stock: Stock }) {
  const watchlist = useWatchlist();
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  const groups = watchlist?.groups ?? [];
  const watched = groups.some((group) => hasStock(group, stock.code));
  const hasChoice = groups.length > 1;

  function toggle(groupId: string, added: boolean) {
    watchlistStore.update((current) =>
      added ? removeStock(current, groupId, stock.code) : addStock(current, groupId, stock),
    );
  }

  function handleClick() {
    if (hasChoice) setOpen(!open);
    else if (watched) toggle(groups[0].id, true);
    else watchlistStore.update((current) => addToFirstGroup(current, stock));
  }

  return (
    <div
      className={styles.watch}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          setOpen(false);
          buttonRef.current?.focus();
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className={styles.watchButton}
        data-watched={watched}
        disabled={!watchlist}
        aria-expanded={hasChoice ? open : undefined}
        aria-controls={hasChoice ? menuId : undefined}
        onClick={handleClick}
      >
        <span aria-hidden="true">{watched ? "★" : "☆"}</span>
        {hasChoice ? (watched ? "관심 그룹 변경" : "관심 종목 추가") : watched ? "관심 종목 제거" : "관심 종목 추가"}
      </button>
      {hasChoice && open && (
        // Safari는 클릭한 체크박스에 포커스를 주지 않으므로 묶음이 대신 받는다.
        <fieldset id={menuId} className={styles.watchMenu} tabIndex={-1}>
          <legend className={styles.srOnly}>{stock.name}을(를) 담을 그룹</legend>
          {groups.map((group) => {
            const added = hasStock(group, stock.code);
            return (
              <label key={group.id}>
                <input type="checkbox" checked={added} onChange={() => toggle(group.id, added)} />
                <span>{group.name}</span>
              </label>
            );
          })}
        </fieldset>
      )}
    </div>
  );
}
