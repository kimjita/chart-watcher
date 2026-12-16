"use client";

import type { Quote, Stock } from "@stock/shared";
import { useRef, useState } from "react";
import { formatChange, formatNumber, formatRate, getDirection } from "./format";
import { focusAfterRemove } from "./focus";
import { Sparkline } from "./Sparkline";
import { StockCombobox } from "./StockCombobox";
import { useQuotes } from "./use-quotes";
import { useWatchlist, watchlistStore } from "./use-watchlist";
import {
  addGroup,
  addStock,
  checkGroupName,
  hasStock,
  MAX_GROUP_NAME,
  removeGroup,
  removeStock,
  renameGroup,
  type WatchGroup,
} from "./watchlist-store";
import styles from "./Watchlist.module.css";

const PROBLEMS = {
  corrupt: "저장된 관심 종목 일부가 손상되어 읽을 수 있는 항목만 불러왔습니다.",
  unsaved: "브라우저에 저장할 수 없어 새로고침하면 변경 내용이 사라집니다.",
};

interface WatchlistProps {
  selectedCode: string;
  onSelect: (code: string) => void;
}

export function Watchlist({ selectedCode, onSelect }: WatchlistProps) {
  const watchlist = useWatchlist();
  const groups = watchlist?.groups ?? [];
  const { quotes, loading, error } = useQuotes(groups.flatMap((group) => group.stocks.map((stock) => stock.code)));
  const [adding, setAdding] = useState(false);
  const addButtonRef = useRef<HTMLButtonElement>(null);

  function closeForm() {
    setAdding(false);
    addButtonRef.current?.focus();
  }

  return (
    <section aria-label="관심 종목" className={styles.panel}>
      <div className={styles.header}>
        <h2>관심 종목</h2>
        <button
          ref={addButtonRef}
          type="button"
          className={styles.textButton}
          aria-expanded={adding}
          disabled={!watchlist}
          onClick={() => setAdding(!adding)}
        >
          그룹 추가
        </button>
      </div>
      {adding && (
        <GroupNameForm
          label="새 그룹 이름"
          submitLabel="추가"
          check={(name) => checkGroupName(groups, name)}
          onSubmit={(name) => {
            watchlistStore.update((current) => addGroup(current, name));
            closeForm();
          }}
          onCancel={closeForm}
        />
      )}
      {watchlist?.problem && (
        <p role="status" className={styles.notice}>
          {PROBLEMS[watchlist.problem]}
        </p>
      )}
      {error && (
        <p role="status" className={styles.notice}>
          시세를 불러오지 못했습니다. {error}
        </p>
      )}
      {!watchlist && <p className={styles.empty}>관심 종목을 불러오는 중…</p>}
      {watchlist && groups.length === 0 && <p className={styles.empty}>그룹이 없습니다. 그룹을 추가하세요.</p>}
      {groups.map((group) => (
        <Group key={group.id} group={group} groups={groups} onRemoved={() => addButtonRef.current?.focus()}>
          {group.stocks.map((stock) => (
            <StockRow
              key={stock.code}
              stock={stock}
              quote={quotes[stock.code]}
              placeholder={loading ? "조회 중" : "시세 없음"}
              selected={stock.code === selectedCode}
              onSelect={() => onSelect(stock.code)}
              onRemove={() => watchlistStore.update((current) => removeStock(current, group.id, stock.code))}
            />
          ))}
        </Group>
      ))}
    </section>
  );
}

interface GroupProps {
  group: WatchGroup;
  groups: WatchGroup[];
  onRemoved: () => void;
  children: React.ReactNode;
}

function Group({ group, groups, onRemoved, children }: GroupProps) {
  const [editor, setEditor] = useState<"add" | "rename" | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const renameRef = useRef<HTMLButtonElement>(null);

  function closeEditor() {
    (editor === "add" ? addRef : renameRef).current?.focus();
    setEditor(null);
  }

  function handleRemove() {
    const count = group.stocks.length;
    if (count > 0 && !window.confirm(`'${group.name}' 그룹과 종목 ${count}개를 삭제할까요?`)) return;
    watchlistStore.update((current) => removeGroup(current, group.id));
    onRemoved();
  }

  return (
    <section aria-label={`${group.name} 그룹`} className={styles.group}>
      <div className={styles.groupHeader}>
        <h3>{group.name}</h3>
        <button
          ref={addRef}
          type="button"
          className={styles.textButton}
          aria-label={`${group.name}에 종목 추가`}
          aria-expanded={editor === "add"}
          onClick={() => setEditor(editor === "add" ? null : "add")}
        >
          종목 추가
        </button>
        <button
          ref={renameRef}
          type="button"
          className={styles.textButton}
          aria-label={`${group.name} 이름 변경`}
          aria-expanded={editor === "rename"}
          onClick={() => setEditor(editor === "rename" ? null : "rename")}
        >
          이름 변경
        </button>
        <button type="button" className={styles.textButton} aria-label={`${group.name} 삭제`} onClick={handleRemove}>
          삭제
        </button>
      </div>
      {editor === "rename" && (
        <GroupNameForm
          label="그룹 이름"
          submitLabel="저장"
          initialName={group.name}
          check={(name) => checkGroupName(groups, name, group.id)}
          onSubmit={(name) => {
            watchlistStore.update((current) => renameGroup(current, group.id, name));
            closeEditor();
          }}
          onCancel={closeEditor}
        />
      )}
      {editor === "add" && (
        <div className={styles.addStock}>
          <StockCombobox
            autoFocus
            label={`${group.name}에 추가할 종목 검색`}
            placeholder="추가할 종목 검색"
            isAdded={(code) => hasStock(group, code)}
            onPick={(stock) => watchlistStore.update((current) => addStock(current, group.id, stock))}
            onEscape={closeEditor}
          />
        </div>
      )}
      {group.stocks.length > 0 ? (
        <ul className={styles.list}>{children}</ul>
      ) : (
        <p className={styles.empty}>담긴 종목이 없습니다.</p>
      )}
    </section>
  );
}

interface GroupNameFormProps {
  label: string;
  submitLabel: string;
  initialName?: string;
  check: (name: string) => string | null;
  onSubmit: (name: string) => void;
  onCancel: () => void;
}

function GroupNameForm({ label, submitLabel, initialName = "", check, onSubmit, onCancel }: GroupNameFormProps) {
  const [name, setName] = useState(initialName);
  const [problem, setProblem] = useState<string | null>(null);

  return (
    <form
      className={styles.form}
      onSubmit={(event) => {
        event.preventDefault();
        const found = check(name);
        setProblem(found);
        if (!found) onSubmit(name);
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) onCancel();
      }}
    >
      <input
        autoFocus
        aria-label={label}
        aria-invalid={problem !== null}
        placeholder={label}
        maxLength={MAX_GROUP_NAME}
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          setProblem(null);
        }}
      />
      <button type="submit" className={styles.button}>
        {submitLabel}
      </button>
      <button type="button" className={styles.button} onClick={onCancel}>
        취소
      </button>
      {problem && (
        <p role="alert" className={styles.formError}>
          {problem}
        </p>
      )}
    </form>
  );
}

interface StockRowProps {
  stock: Stock;
  quote?: Quote;
  /** 시세가 없을 때 대신 보여 줄 문구 */
  placeholder: string;
  selected: boolean;
  onSelect: () => void;
  onRemove: () => void;
}

function StockRow({ stock, quote, placeholder, selected, onSelect, onRemove }: StockRowProps) {
  return (
    <li className={styles.row} data-selected={selected}>
      <button type="button" className={styles.select} aria-current={selected || undefined} onClick={onSelect}>
        <span className={styles.stock}>
          <span className={styles.name} title={stock.name}>
            {stock.name}
          </span>
          <span className={styles.code}>{stock.code}</span>
        </span>
        <Sparkline code={stock.code} quote={quote} />
        {quote ? (
          <span className={styles.quote}>
            <span>{formatNumber(quote.price)}</span>
            <span
              className={styles.rate}
              data-direction={getDirection(quote.change)}
              title={`전일 대비 ${formatChange(quote.change)}원`}
            >
              {formatRate(quote.changeRate)}
            </span>
          </span>
        ) : (
          <span className={`${styles.quote} ${styles.code}`}>{placeholder}</span>
        )}
      </button>
      <button
        type="button"
        className={styles.remove}
        aria-label={`${stock.name} 제거`}
        onClick={(event) => {
          focusAfterRemove(event.currentTarget, "button");
          onRemove();
        }}
      >
        ×
      </button>
    </li>
  );
}
