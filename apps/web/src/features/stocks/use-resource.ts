import { useEffect, useEffectEvent, useState } from "react";

/** 조회에 실패하면 서버 복구가 화면에 곧 드러나도록 더 짧은 간격으로 다시 조회한다. */
const ERROR_REFRESH_MS = 5_000;

interface Settled<T> {
  key: string;
  data?: T;
  error?: string;
}

export interface Resource<T> {
  data?: T;
  error?: string;
  loading: boolean;
  retry: () => void;
}

/**
 * key가 가리키는 데이터를 조회한다. key가 null이면 조회하지 않는다.
 * key가 바뀌면 이전 요청을 취소하고, 결과를 key와 함께 보관해 늦은 응답이 새 화면에 섞이지 않게 한다.
 * refreshMs를 주면 주기적으로 다시 조회하며, 재조회에 실패해도 마지막 데이터는 유지한다.
 * 실패했을 때는 errorRefreshMs 뒤에 다시 조회한다.
 */
export function useResource<T>(
  key: string | null,
  load: (signal: AbortSignal) => Promise<T>,
  refreshMs?: number,
  errorRefreshMs = ERROR_REFRESH_MS,
): Resource<T> {
  const [settled, setSettled] = useState<Settled<T> | null>(null);
  const [attempt, setAttempt] = useState(0);
  const loadLatest = useEffectEvent(load);

  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;

    async function run(currentKey: string) {
      let delay = refreshMs;
      try {
        const data = await loadLatest(controller.signal);
        if (controller.signal.aborted) return;
        setSettled({ key: currentKey, data });
      } catch (cause) {
        if (controller.signal.aborted) return;
        // fetch의 네트워크 오류 문구는 영어이고 브라우저마다 다르다.
        const error =
          cause instanceof TypeError || !(cause instanceof Error) ? "시세 서버에 연결할 수 없습니다." : cause.message;
        setSettled((previous) => ({
          key: currentKey,
          data: previous?.key === currentKey ? previous.data : undefined,
          error,
        }));
        delay &&= Math.min(delay, errorRefreshMs);
      }
      if (delay) timer = setTimeout(() => run(currentKey), delay);
    }

    void run(key);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [key, attempt, refreshMs, errorRefreshMs]);

  const current = settled?.key === key ? settled : null;
  return {
    data: current?.data,
    error: current?.error,
    loading: key !== null && current === null,
    retry: () => {
      setSettled(null);
      setAttempt((value) => value + 1);
    },
  };
}
