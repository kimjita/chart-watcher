/**
 * 목록에서 항목을 지우면 누른 버튼도 사라지므로, 지우기 전에 이웃 항목의 삭제 버튼(마지막 버튼)으로 포커스를 옮긴다.
 * 남는 항목이 없으면 같은 구역에서 fallback에 맞는 첫 요소로 옮긴다.
 */
export function focusAfterRemove(button: HTMLElement, fallback: string) {
  const item = button.closest("li");
  const neighbor = item?.nextElementSibling ?? item?.previousElementSibling;
  const target =
    neighbor?.querySelector<HTMLElement>("button:last-of-type") ??
    button.closest("section")?.querySelector<HTMLElement>(fallback);
  target?.focus();
}
