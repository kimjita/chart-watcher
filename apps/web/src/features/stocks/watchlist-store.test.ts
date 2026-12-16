import type { Stock } from "@stock/shared";
import { describe, expect, it, vi } from "vitest";
import {
  addGroup,
  addStock,
  addToFirstGroup,
  checkGroupName,
  createWatchlistStore,
  parseGroups,
  removeGroup,
  removeStock,
  renameGroup,
  STORAGE_KEY,
  type WatchGroup,
} from "./watchlist-store";

const samsung: Stock = { code: "005930", name: "삼성전자", market: "KOSPI" };
const alphanumeric: Stock = { code: "0001A0", name: "영문코드", market: "KOSDAQ" };
const groups: WatchGroup[] = [
  { id: "g1", name: "반도체", stocks: [samsung] },
  { id: "g2", name: "기타", stocks: [] },
];

function fakeStorage(initial?: string) {
  const values = new Map<string, string>(initial === undefined ? [] : [[STORAGE_KEY, initial]]);
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
  };
}

describe("그룹 편집", () => {
  it("삭제한 뒤에 만든 그룹도 id가 겹치지 않는다", () => {
    const next = addGroup(removeGroup(groups, "g1"), " 배당 ");
    expect(next.map(({ id, name }) => [id, name])).toEqual([["g2", "기타"], ["g3", "배당"]]);
  });

  it("비었거나 길거나 중복된 이름을 거부한다", () => {
    expect(checkGroupName(groups, "  ")).not.toBeNull();
    expect(checkGroupName(groups, "가".repeat(21))).not.toBeNull();
    expect(checkGroupName(groups, "기타 ")).not.toBeNull();
    expect(checkGroupName(groups, "기타", "g2")).toBeNull();
    expect(renameGroup(groups, "g1", "기타")).toEqual(groups);
    expect(renameGroup(groups, "g1", "칩")[0].name).toBe("칩");
  });

  it("종목을 해당 그룹에만 한 번 추가하고 제거한다", () => {
    const added = addStock(addStock(groups, "g2", alphanumeric), "g2", alphanumeric);
    expect(added.map((group) => group.stocks.length)).toEqual([1, 1]);
    expect(removeStock(added, "g2", "0001A0")).toEqual(groups);
  });

  it("상세 정보를 넘겨도 종목 정보만 저장한다", () => {
    const detail = { ...samsung, prevClose: 1000 };
    expect(addStock(groups, "g2", detail)[1].stocks).toEqual([samsung]);
  });

  it("그룹이 없으면 기본 그룹을 만들어 추가한다", () => {
    expect(addToFirstGroup([], samsung)).toEqual([{ id: "g1", name: "관심 종목", stocks: [samsung] }]);
  });
});

describe("parseGroups", () => {
  it("저장값이 없으면 빈 기본 그룹으로 시작한다", () => {
    expect(parseGroups(null)).toEqual({ groups: [{ id: "g1", name: "관심 종목", stocks: [] }], problem: null });
  });

  it("정상 저장값과 사용자가 비운 목록은 그대로 읽는다", () => {
    expect(parseGroups(JSON.stringify(groups))).toEqual({ groups, problem: null });
    expect(parseGroups("[]")).toEqual({ groups: [], problem: null });
  });

  it.each(["{깨짐", "null", '{"a":1}', "[1]"])("읽을 수 없는 값 %s은 기본 그룹으로 바꾸고 알린다", (raw) => {
    expect(parseGroups(raw)).toEqual({ ...parseGroups(null), problem: "corrupt" });
  });

  it("손상된 항목만 버린다", () => {
    const raw = JSON.stringify([
      { id: "g1", name: "반도체", stocks: [samsung, { code: 5930 }, { ...samsung, code: "5930" }, null] },
      { id: "g1", name: "중복 id", stocks: [] },
      { name: "id 없음", stocks: [] },
      groups[1],
    ]);
    expect(parseGroups(raw)).toEqual({ groups, problem: "corrupt" });
  });
});

describe("createWatchlistStore", () => {
  it("바뀌지 않으면 같은 스냅샷을 반환한다", () => {
    const store = createWatchlistStore(() => fakeStorage());
    expect(store.getSnapshot()).toBe(store.getSnapshot());
  });

  it("변경을 저장하고 모든 구독자에게 알린다", () => {
    const storage = fakeStorage(JSON.stringify(groups));
    const store = createWatchlistStore(() => storage);
    const [panel, list] = [vi.fn(), vi.fn()];
    store.subscribe(panel);
    const unsubscribe = store.subscribe(list);

    store.update((current) => addStock(current, "g2", alphanumeric));
    expect(panel).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledTimes(1);
    expect(parseGroups(storage.getItem(STORAGE_KEY)).groups).toEqual(store.getSnapshot().groups);

    unsubscribe();
    store.update((current) => removeGroup(current, "g2"));
    expect(panel).toHaveBeenCalledTimes(2);
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("다른 탭의 변경을 다시 읽는다", () => {
    const storage = fakeStorage();
    const store = createWatchlistStore(() => storage);
    store.getSnapshot();
    storage.setItem(STORAGE_KEY, JSON.stringify(groups));
    store.reload();
    expect(store.getSnapshot().groups).toEqual(groups);
  });

  it("다른 탭이 방금 바꾼 내용을 덮어쓰지 않는다", () => {
    const storage = fakeStorage(JSON.stringify(groups));
    const [first, second] = [createWatchlistStore(() => storage), createWatchlistStore(() => storage)];
    first.getSnapshot();
    second.update((current) => removeGroup(current, "g2"));
    first.update((current) => removeStock(current, "g1", samsung.code));
    expect(first.getSnapshot().groups).toEqual([{ ...groups[0], stocks: [] }]);
  });

  it("저장소를 쓸 수 없어도 화면 상태는 유지하고 알린다", () => {
    const store = createWatchlistStore(() => {
      throw new Error("접근 차단");
    });
    store.update((current) => addToFirstGroup(current, samsung));
    expect(store.getSnapshot().problem).toBe("unsaved");
    expect(store.getSnapshot().groups[0].stocks).toEqual([samsung]);
  });
});
