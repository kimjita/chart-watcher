"use client";

import { useState, type FormEvent } from "react";
import type { Stock } from "@stock/shared";
import { formatNumber, formatRate, formatTime } from "@/features/stocks/format";
import { focusAfterRemove } from "@/features/stocks/focus";
import { useHealth } from "@/features/stocks/use-health";
import { REFRESH_MS } from "@/features/stocks/use-quotes";
import { useResource } from "@/features/stocks/use-resource";
import { getStockDetail } from "@/lib/api";
import {
  ALERT_KINDS,
  checkNewAlert,
  describeCondition,
  isPriceKind,
  rearm,
  type AlertKind,
  type PriceAlert,
} from "./alerts";
import styles from "./AlertPanel.module.css";
import { alertStore, useAlertMonitor, useAlerts } from "./use-alerts";
import { notify, requestNotification, useNotificationStatus } from "./use-notification";

const KIND_LABELS: Record<AlertKind, string> = {
  priceAbove: "목표가 이상",
  priceBelow: "목표가 이하",
  rateUp: "상승률 이상",
  rateDown: "하락률 이상",
};

function stateText({ state, kind }: PriceAlert): string {
  if (state === "new") return "시세 확인 중";
  if (state === "cleared") return "감시 중";
  return isPriceKind(kind)
    ? "이미 도달함 · 벗어난 뒤 다시 도달하면 알림"
    : "이미 도달함 · 벗어난 뒤 다시 도달하거나 다음 거래일에 도달하면 알림";
}

const PROBLEMS = {
  corrupt: "저장된 알림 일부가 손상되어 읽을 수 있는 알림만 불러왔습니다.",
  unsaved: "브라우저에 저장하지 못해 새로고침하면 알림이 사라집니다.",
};

/** 종가로 확인할 때도 맞는 문구가 되도록 '현재가' 대신 시세의 기준 시각을 적는다. */
function firedText({ firedQuote }: PriceAlert): string {
  if (!firedQuote) return "";
  return `${formatNumber(firedQuote.price)}원 (${formatRate(firedQuote.changeRate)}) · ${formatTime(firedQuote.time)} 기준`;
}

interface AlertPanelProps {
  selectedCode: string;
  onSelect: (code: string) => void;
}

export function AlertPanel({ selectedCode, onSelect }: AlertPanelProps) {
  const snapshot = useAlerts();
  const isDaily = useHealth().data?.source === "public";
  const alerts = snapshot?.alerts ?? [];
  const [toasts, setToasts] = useState<PriceAlert[]>([]);
  const dismiss = (id: string) => setToasts((current) => current.filter((toast) => toast.id !== id));

  const { error, missing } = useAlertMonitor(alerts, (alert) => {
    setToasts((current) => [alert, ...current.filter((toast) => toast.id !== alert.id)]);
    notify(`${alert.stock.name} ${describeCondition(alert)}`, {
      // 여러 탭에서 동시에 울리면 하나로 합치고, 다시 켠 뒤 울리면 새 알림으로 띄운다.
      tag: `${alert.id}:${alert.firedQuote?.time}`,
      body: firedText(alert),
      onClick: () => onSelect(alert.stock.code),
    });
  });

  return (
    <section className={styles.panel} aria-label="가격 알림">
      <h2>가격 알림</h2>
      <NotificationStatusRow />
      {isDaily && <p className={styles.hint}>일별 종가로 확인하므로 하루 한 번, 다음 영업일 오후에 판단합니다.</p>}
      <NewAlert key={selectedCode} code={selectedCode} alerts={alerts} />
      {snapshot && alerts.length === 0 && <p className={styles.hint}>등록한 알림이 없습니다.</p>}
      <ul className={styles.list}>
        {alerts.map((alert) => (
          <li key={alert.id} data-fired={alert.state === "fired"}>
            <button type="button" className={styles.select} onClick={() => onSelect(alert.stock.code)}>
              <span>
                {alert.stock.name} <strong>{describeCondition(alert)}</strong>
              </span>
              <span className={styles.state}>
                {alert.state === "fired"
                  ? `도달 · ${firedText(alert)}`
                  : missing.includes(alert.stock.code)
                    ? "시세가 없어 감시할 수 없음"
                    : stateText(alert)}
              </span>
            </button>
            {alert.state === "fired" && (
              <button
                type="button"
                className={styles.action}
                onClick={(event) => {
                  // 누른 버튼이 사라지므로 같은 항목의 첫 버튼으로 포커스를 옮긴다.
                  event.currentTarget.closest("li")?.querySelector("button")?.focus();
                  alertStore.update((list) => rearm(list, alert.id));
                }}
              >
                다시 켜기
              </button>
            )}
            <button
              type="button"
              className={styles.action}
              aria-label={`${alert.stock.name} ${describeCondition(alert)} 알림 삭제`}
              onClick={(event) => {
                focusAfterRemove(event.currentTarget, "input");
                alertStore.update((list) => list.filter((item) => item.id !== alert.id));
              }}
            >
              ×
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="status" className={styles.problem}>시세를 받지 못해 알림이 늦어질 수 있습니다. {error}</p>}
      {snapshot?.problem && <p role="status" className={styles.problem}>{PROBLEMS[snapshot.problem]}</p>}

      <div className={styles.toasts} role="alert">
        {toasts.map((toast) => (
          <div key={toast.id} className={styles.toast}>
            <button
              type="button"
              className={styles.select}
              onClick={() => {
                onSelect(toast.stock.code);
                dismiss(toast.id);
              }}
            >
              <strong>
                {toast.stock.name} {describeCondition(toast)}
              </strong>
              <span className={styles.state}>{firedText(toast)}</span>
            </button>
            <button type="button" className={styles.action} aria-label="알림 닫기" onClick={() => dismiss(toast.id)}>
              ×
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}

function NotificationStatusRow() {
  const status = useNotificationStatus();
  if (status === "default") {
    return (
      <button type="button" className={styles.enable} onClick={() => void requestNotification()}>
        브라우저 알림 켜기
      </button>
    );
  }
  const text = {
    granted: "이 페이지를 열어 둔 동안 브라우저 알림을 보냅니다.",
    denied: "브라우저 알림이 차단되어 화면 안에서만 알립니다. 브라우저의 사이트 설정에서 허용할 수 있습니다.",
    unsupported: "이 브라우저는 알림을 지원하지 않아 화면 안에서만 알립니다.",
  };
  return <p className={styles.hint}>{status && text[status]}</p>;
}

function NewAlert({ code, alerts }: { code: string; alerts: readonly PriceAlert[] }) {
  const { data: detail, error } = useResource(code, (signal) => getStockDetail(code, signal), REFRESH_MS);
  const [kind, setKind] = useState<AlertKind>("priceAbove");
  const [value, setValue] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const isPrice = isPriceKind(kind);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!detail) return;
    const condition = { kind, value: Number(value) };
    const reason = checkNewAlert(alerts, code, condition);
    setProblem(reason);
    if (reason) return;
    const stock: Stock = { code: detail.code, name: detail.name, market: detail.market };
    alertStore.update((list) => [...list, { id: crypto.randomUUID(), stock, ...condition, state: "new" }]);
    setValue("");
  }

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <p>{detail?.name ?? code}</p>
      <select
        aria-label="알림 조건"
        value={kind}
        onChange={(event) => {
          setKind(event.target.value as AlertKind);
          setValue("");
          setProblem(null);
        }}
      >
        {ALERT_KINDS.map((item) => (
          <option key={item} value={item}>
            {KIND_LABELS[item]}
          </option>
        ))}
      </select>
      <label>
        <input
          type="number"
          inputMode="decimal"
          aria-label={isPrice ? "목표가(원)" : "등락률(%)"}
          placeholder={isPrice ? String(detail?.quote.price ?? "") : "5"}
          step={isPrice ? 1 : 0.1}
          value={value}
          onChange={(event) => setValue(event.target.value)}
        />
        {isPrice ? "원" : "%"}
      </label>
      <button type="submit" disabled={!detail}>
        추가
      </button>
      {problem && <p role="alert" className={styles.formProblem}>{problem}</p>}
      {!detail && error && (
        <p role="status" className={styles.formProblem}>종목 정보를 불러오지 못해 알림을 추가할 수 없습니다. {error}</p>
      )}
    </form>
  );
}
