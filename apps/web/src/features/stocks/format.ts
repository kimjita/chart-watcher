const JO = 1_0000_0000_0000;
const EOK = 1_0000_0000;

const number = new Intl.NumberFormat("ko-KR");
const dateTime = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});

export type Direction = "up" | "down" | "flat";

export function getDirection(change: number): Direction {
  if (change > 0) return "up";
  return change < 0 ? "down" : "flat";
}

export const formatNumber = (value: number) => number.format(value);

/** 색을 구분하기 어려워도 방향을 알 수 있도록 화살표를 함께 쓴다. */
export function formatChange(change: number): string {
  const arrow = { up: "▲ ", down: "▼ ", flat: "" }[getDirection(change)];
  return arrow + number.format(Math.abs(change));
}

export function formatRate(rate: number): string {
  const size = Math.abs(rate).toFixed(2);
  if (size === "0.00") return "0.00%";
  return `${rate > 0 ? "+" : "-"}${size}%`;
}

/** 억 단위로 반올림한 뒤 조와 억으로 나눈다. 1억 원 미만은 원 단위로 쓴다. */
export function formatMarketCap(won: number): string {
  if (won < EOK) return `${number.format(won)}원`;
  const totalEok = Math.round(won / EOK);
  const jo = Math.floor(totalEok / (JO / EOK));
  const eok = totalEok % (JO / EOK);
  return [jo > 0 && `${number.format(jo)}조`, eok > 0 && `${number.format(eok)}억`].filter(Boolean).join(" ") + " 원";
}

const date = new Intl.DateTimeFormat("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });

export const formatDate = (epochSeconds: number) => date.format(epochSeconds * 1000);
export const formatTime = (epochSeconds: number) => dateTime.format(epochSeconds * 1000);
