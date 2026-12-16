import type { ClientMessage, Quote, ServerMessage } from "@stock/shared";
import { API_URL } from "./api";

type Listener = (quote: Quote) => void;

const RECONNECT_MS = 2000;
const listeners = new Map<string, Set<Listener>>();
const reconnectListeners = new Set<() => void>();
let socket: WebSocket | null = null;
/** 연결이 끊겼거나 실패해 놓친 시세가 있을 수 있는 상태 */
let missed = false;
let syncTimer: ReturnType<typeof setTimeout> | undefined;

function sync() {
  if (socket?.readyState !== WebSocket.OPEN) return;
  const message: ClientMessage = { type: "subscribe", codes: [...listeners.keys()] };
  socket.send(JSON.stringify(message));
}

function connect() {
  if (socket || listeners.size === 0) return;
  const current = new WebSocket(`${API_URL.replace(/^http/, "ws")}/ws`);
  socket = current;
  current.onopen = () => {
    sync();
    if (!missed) return;
    missed = false;
    reconnectListeners.forEach((listener) => listener());
  };
  current.onmessage = (event) => {
    const message = JSON.parse(event.data as string) as ServerMessage;
    if (message.type === "quote") {
      listeners.get(message.quote.code)?.forEach((listener) => listener(message.quote));
    }
  };
  current.onclose = () => {
    socket = null;
    missed = true;
    setTimeout(connect, RECONNECT_MS);
  };
}

function scheduleSync() {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(sync, 0);
}

/**
 * 화면 전체가 WebSocket 하나를 공유한다. 반환된 함수를 호출하면 구독을 해제한다.
 * onReconnect는 끊긴 동안 놓친 시세를 다시 조회할 수 있도록, 끊겼다가 다시 연결되었을 때 호출한다.
 */
export function subscribeQuotes(codes: string[], listener: Listener, onReconnect?: () => void): () => void {
  for (const code of codes) {
    const set = listeners.get(code) ?? new Set<Listener>();
    set.add(listener);
    listeners.set(code, set);
  }
  if (onReconnect) reconnectListeners.add(onReconnect);
  connect();
  scheduleSync();

  return () => {
    for (const code of codes) {
      const set = listeners.get(code);
      set?.delete(listener);
      if (set?.size === 0) listeners.delete(code);
    }
    if (onReconnect) reconnectListeners.delete(onReconnect);
    scheduleSync();
  };
}
