import { useSyncExternalStore } from "react";

export type NotificationStatus = NotificationPermission | "unsupported";

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((listener) => listener());

function subscribe(listener: () => void) {
  listeners.add(listener);
  // 브라우저 설정에서 권한을 바꾸고 돌아온 경우를 반영한다.
  window.addEventListener("focus", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("focus", listener);
  };
}

const getStatus = (): NotificationStatus => ("Notification" in window ? Notification.permission : "unsupported");

export const useNotificationStatus = () =>
  useSyncExternalStore<NotificationStatus | null>(subscribe, getStatus, () => null);

/** 사용자가 버튼을 눌렀을 때만 호출해야 브라우저가 권한 창을 띄운다. */
export async function requestNotification() {
  await Notification.requestPermission();
  emit();
}

interface NotifyOptions {
  /** 같은 tag의 알림은 하나만 표시된다. 먼저 뜬 알림이 남아 있으면 소리 없이 교체된다. */
  tag: string;
  body: string;
  onClick: () => void;
}

export function notify(title: string, { tag, body, onClick }: NotifyOptions) {
  if (getStatus() !== "granted") return;
  try {
    const notification = new Notification(title, { tag, body });
    notification.onclick = () => {
      window.focus();
      onClick();
      notification.close();
    };
  } catch {
    // 일부 모바일 브라우저는 생성자를 지원하지 않는다. 화면 안 알림은 그대로 표시된다.
  }
}
