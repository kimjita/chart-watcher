"use client";

import type { Stock } from "@stock/shared";
import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { searchStocks } from "@/lib/api";
import styles from "./StockCombobox.module.css";
import { useResource } from "./use-resource";

const DEBOUNCE_MS = 200;

interface StockComboboxProps {
  label: string;
  placeholder: string;
  onPick: (stock: Stock) => void;
  /** true인 종목은 목록에 "추가됨"으로 표시한다. */
  isAdded?: (code: string) => boolean;
  /** 닫을 목록도 지울 검색어도 없을 때 Esc를 누르면 호출한다. */
  onEscape?: () => void;
  autoFocus?: boolean;
}

export function StockCombobox({ label, placeholder, onPick, isAdded, onEscape, autoFocus }: StockComboboxProps) {
  const id = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState({ query: "", index: 0 });

  const typed = text.trim();
  useEffect(() => {
    const timer = setTimeout(() => setQuery(typed), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [typed]);

  // 입력과 조회한 검색어가 다르면 이전 결과이므로 보여 주지도, 선택하지도 않는다.
  const settled = typed !== "" && typed === query;
  const search = useResource(query || null, (signal) => searchStocks(query, signal));
  const stocks = settled && search.data ? search.data : [];
  const activeIndex = active.query === query ? Math.min(active.index, stocks.length - 1) : 0;
  const showPopup = open && typed !== "";
  const showList = showPopup && stocks.length > 0;

  useEffect(() => {
    if (showList) listRef.current?.children[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [showList, activeIndex]);

  function pick(stock: Stock) {
    onPick(stock);
    setText("");
    setQuery("");
    setOpen(false);
  }

  function move(step: number) {
    if (!showPopup) {
      setOpen(true);
    } else if (stocks.length > 0) {
      setActive({ query, index: (activeIndex + step + stocks.length) % stocks.length });
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // 한글 조합 중의 키 입력은 IME가 쓴다. Safari는 조합을 끝내는 Enter를 keyCode 229로만 알려 준다.
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;

    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      move(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Enter" && showList) {
      event.preventDefault();
      pick(stocks[activeIndex]);
    } else if (event.key === "Escape") {
      event.preventDefault();
      if (showPopup) setOpen(false);
      else if (text) setText("");
      else onEscape?.();
    }
  }

  let message = "";
  if (showPopup) {
    if (!settled || search.loading) message = "검색 중…";
    else if (search.error) message = search.error;
    else if (stocks.length === 0) message = "검색 결과가 없습니다.";
  }

  return (
    <div
      className={styles.root}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
    >
      <input
        className={styles.input}
        type="text"
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={`${id}-list`}
        aria-activedescendant={showList ? `${id}-${activeIndex}` : undefined}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        autoFocus={autoFocus}
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setOpen(true);
          // 같은 검색어를 다시 입력해도 예전에 고른 위치가 아니라 첫 결과부터 시작한다.
          setActive({ query: "", index: 0 });
        }}
        onClick={() => setOpen(true)}
        onKeyDown={handleKeyDown}
      />
      <div className={styles.popup} hidden={!showPopup}>
        <ul ref={listRef} id={`${id}-list`} role="listbox" aria-label={`${label} 결과`} className={styles.list}>
          {showList &&
            stocks.map((stock, index) => (
              <li
                key={stock.code}
                id={`${id}-${index}`}
                role="option"
                aria-selected={index === activeIndex}
                className={styles.option}
                // 입력 칸의 포커스를 유지한다.
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => {
                  if (index !== activeIndex) setActive({ query, index });
                }}
                onClick={() => pick(stock)}
              >
                <span className={styles.name}>{stock.name}</span>
                <span className={styles.meta}>
                  {isAdded?.(stock.code) && "추가됨 · "}
                  {stock.code} · {stock.market}
                </span>
              </li>
            ))}
        </ul>
        {message && (
          <p className={styles.message}>
            {message}
            {settled && search.error && (
              <button type="button" className={styles.retry} onClick={search.retry}>
                다시 시도
              </button>
            )}
          </p>
        )}
      </div>
      <span role="status" className={styles.srOnly}>
        {showList ? `검색 결과 ${stocks.length}개` : message}
      </span>
    </div>
  );
}
