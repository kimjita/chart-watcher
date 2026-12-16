"use client";

import { useState, type FormEvent } from "react";
import {
  checkSettings,
  DEFAULT_SETTINGS,
  MAX_MA_LINES,
  MAX_PERIOD,
  type IndicatorKey,
  type IndicatorSettings,
} from "./indicator-settings";
import styles from "./IndicatorControls.module.css";

const LABELS: Record<IndicatorKey, string> = {
  ma: "이동평균",
  bollinger: "볼린저 밴드",
  rsi: "RSI",
  macd: "MACD",
};

interface IndicatorControlsProps {
  settings: IndicatorSettings;
  onChange: (settings: IndicatorSettings) => void;
}

export function IndicatorControls({ settings, onChange }: IndicatorControlsProps) {
  const [open, setOpen] = useState(false);
  const toggle = <K extends IndicatorKey>(key: K) =>
    onChange({ ...settings, [key]: { ...settings[key], enabled: !settings[key].enabled } });

  return (
    <div className={styles.controls}>
      <div className={styles.row} role="group" aria-label="기술적 지표">
        {(Object.keys(LABELS) as IndicatorKey[]).map((key) => (
          <button key={key} type="button" aria-pressed={settings[key].enabled} onClick={() => toggle(key)}>
            {LABELS[key]}
          </button>
        ))}
        <button type="button" className={styles.settings} aria-expanded={open} onClick={() => setOpen(!open)}>
          지표 설정
        </button>
      </div>
      {open && (
        <SettingsForm
          settings={settings}
          onCancel={() => setOpen(false)}
          onSubmit={(next) => {
            onChange(next);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

interface SettingsFormProps {
  settings: IndicatorSettings;
  onSubmit: (settings: IndicatorSettings) => void;
  onCancel: () => void;
}

/** 입력 중인 값은 문자열로 두고 적용할 때 검사한다. */
function toDraft({ ma, bollinger, rsi, macd }: IndicatorSettings) {
  return {
    ma: Array.from({ length: MAX_MA_LINES }, (_, index) => String(ma.periods[index] ?? "")),
    bollinger: [bollinger.period, bollinger.multiplier].map(String),
    rsi: [String(rsi.period)],
    macd: [macd.fast, macd.slow, macd.signal].map(String),
  };
}

const FIELDS: Record<IndicatorKey, string[]> = {
  ma: Array.from({ length: MAX_MA_LINES }, (_, index) => `${index + 1}번 선`),
  bollinger: ["기간", "배수"],
  rsi: ["기간"],
  macd: ["단기", "장기", "시그널"],
};

function SettingsForm({ settings, onSubmit, onCancel }: SettingsFormProps) {
  const [draft, setDraft] = useState(() => toDraft(settings));
  const [problem, setProblem] = useState<string | null>(null);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    // "1e"처럼 숫자가 아닌 입력은 값이 빈 문자열로 와서, 일부러 비운 칸과 구별되지 않는다.
    const unreadable = [...event.currentTarget.querySelectorAll("input")].find((input) => input.validity.badInput);
    if (unreadable) {
      setProblem("숫자가 아닌 값이 있습니다. 커서가 있는 칸을 고쳐 주세요.");
      unreadable.focus();
      return;
    }
    const [period, multiplier] = draft.bollinger.map(Number);
    const [fast, slow, signal] = draft.macd.map(Number);
    const next: IndicatorSettings = {
      ma: { ...settings.ma, periods: draft.ma.filter((text) => text.trim()).map(Number) },
      bollinger: { ...settings.bollinger, period, multiplier },
      rsi: { ...settings.rsi, period: Number(draft.rsi[0]) },
      macd: { ...settings.macd, fast, slow, signal },
    };
    const reason = checkSettings(next);
    setProblem(reason);
    if (!reason) onSubmit(next);
  }

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      {(Object.keys(FIELDS) as IndicatorKey[]).map((key) => (
        <fieldset key={key}>
          <legend>{LABELS[key]}</legend>
          {FIELDS[key].map((label, index) => (
            <label key={label}>
              {label}
              <input
                type="number"
                min={label === "배수" ? 0.5 : 2}
                max={label === "배수" ? 5 : MAX_PERIOD}
                step={label === "배수" ? 0.1 : 1}
                value={draft[key][index]}
                onChange={(event) =>
                  setDraft({ ...draft, [key]: draft[key].with(index, event.target.value) })
                }
              />
            </label>
          ))}
        </fieldset>
      ))}
      <p className={styles.hint}>이동평균은 칸을 비우면 그 선을 그리지 않습니다.</p>
      {problem && <p role="alert">{problem}</p>}
      <div className={styles.actions}>
        <button type="button" onClick={() => setDraft(toDraft(DEFAULT_SETTINGS))}>
          기본값
        </button>
        <button type="button" onClick={onCancel}>
          취소
        </button>
        <button type="submit" className={styles.apply}>
          적용
        </button>
      </div>
    </form>
  );
}
