import type { Stock } from "@stock/shared";

export const STORAGE_KEY = "stock-monitor:watchlist";
export const DEFAULT_GROUP_NAME = "관심 종목";
export const MAX_GROUP_NAME = 20;

export interface WatchGroup {
  id: string;
  name: string;
  stocks: Stock[];
}

export interface WatchlistSnapshot {
  groups: WatchGroup[];
  /** corrupt: 저장값 일부를 읽지 못함, unsaved: 저장소에 쓰지 못함 */
  problem: "corrupt" | "unsaved" | null;
}

type Groups = readonly WatchGroup[];

// ---- 그룹 편집 (순수 함수) ----

function newGroup(groups: Groups, name: string, stocks: Stock[] = []): WatchGroup {
  const ids = new Set(groups.map((group) => group.id));
  let number = groups.length + 1;
  while (ids.has(`g${number}`)) number += 1;
  return { id: `g${number}`, name: name.trim(), stocks };
}

/** 사용할 수 없는 이름이면 이유를, 사용할 수 있으면 null을 반환한다. */
export function checkGroupName(groups: Groups, name: string, ownId?: string): string | null {
  const trimmed = name.trim();
  if (!trimmed) return "그룹 이름을 입력하세요.";
  if (trimmed.length > MAX_GROUP_NAME) return `그룹 이름은 ${MAX_GROUP_NAME}자까지 쓸 수 있습니다.`;
  if (groups.some((group) => group.id !== ownId && group.name === trimmed)) return "같은 이름의 그룹이 있습니다.";
  return null;
}

export const addGroup = (groups: Groups, name: string): WatchGroup[] =>
  checkGroupName(groups, name) ? [...groups] : [...groups, newGroup(groups, name)];

export const renameGroup = (groups: Groups, id: string, name: string): WatchGroup[] =>
  checkGroupName(groups, name, id)
    ? [...groups]
    : groups.map((group) => (group.id === id ? { ...group, name: name.trim() } : group));

export const removeGroup = (groups: Groups, id: string): WatchGroup[] => groups.filter((group) => group.id !== id);

export const hasStock = (group: WatchGroup, code: string) => group.stocks.some((stock) => stock.code === code);

export function addStock(groups: Groups, groupId: string, { code, name, market }: Stock): WatchGroup[] {
  return groups.map((group) =>
    group.id === groupId && !hasStock(group, code)
      ? { ...group, stocks: [...group.stocks, { code, name, market }] }
      : group,
  );
}

export const removeStock = (groups: Groups, groupId: string, code: string): WatchGroup[] =>
  groups.map((group) =>
    group.id === groupId ? { ...group, stocks: group.stocks.filter((stock) => stock.code !== code) } : group,
  );

/** 첫 그룹에 추가한다. 그룹이 하나도 없으면 기본 그룹을 만든다. */
export function addToFirstGroup(groups: Groups, stock: Stock): WatchGroup[] {
  const target = groups.length > 0 ? groups : [newGroup([], DEFAULT_GROUP_NAME)];
  return addStock(target, target[0].id, stock);
}

// ---- 저장값 해석 ----

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** 서버는 형식이 틀린 코드가 하나라도 있으면 요청 전체를 거절하므로 코드 형식까지 확인한다. */
export const isStock = (value: unknown): value is Stock =>
  isRecord(value) &&
  typeof value.code === "string" &&
  /^[0-9A-Za-z]{6}$/.test(value.code) &&
  typeof value.name === "string" &&
  (value.market === "KOSPI" || value.market === "KOSDAQ");

const defaultGroups = () => [newGroup([], DEFAULT_GROUP_NAME)];

/** 손상된 저장값에서는 읽을 수 있는 그룹과 종목만 살린다. */
export function parseGroups(raw: string | null): WatchlistSnapshot {
  if (raw === null) return { groups: defaultGroups(), problem: null };

  let saved: unknown;
  try {
    saved = JSON.parse(raw);
  } catch {
    return { groups: defaultGroups(), problem: "corrupt" };
  }
  if (!Array.isArray(saved)) return { groups: defaultGroups(), problem: "corrupt" };

  let corrupt = false;
  let groups: WatchGroup[] = [];
  for (const item of saved as unknown[]) {
    const valid =
      isRecord(item) &&
      typeof item.id === "string" &&
      typeof item.name === "string" &&
      Array.isArray(item.stocks) &&
      !groups.some((group) => group.id === item.id) &&
      checkGroupName(groups, item.name) === null;
    if (!valid) {
      corrupt = true;
      continue;
    }
    const { id, name, stocks } = item as { id: string; name: string; stocks: unknown[] };
    groups.push({ id, name: name.trim(), stocks: [] });
    for (const stock of stocks) {
      if (isStock(stock)) groups = addStock(groups, id, stock);
      else corrupt = true;
    }
  }
  if (corrupt && groups.length === 0) groups = defaultGroups();
  return { groups, problem: corrupt ? "corrupt" : null };
}

// ---- 저장소 ----

type WatchlistStorage = Pick<Storage, "getItem" | "setItem">;

/** getStorage는 저장소 접근이 막힌 브라우저에서 예외를 던질 수 있다. */
export function createWatchlistStore(getStorage: () => WatchlistStorage) {
  const listeners = new Set<() => void>();
  let snapshot: WatchlistSnapshot | null = null;

  function read(): WatchlistSnapshot {
    try {
      return parseGroups(getStorage().getItem(STORAGE_KEY));
    } catch {
      return { groups: defaultGroups(), problem: "unsaved" };
    }
  }

  const getSnapshot = () => (snapshot ??= read());
  const emit = () => listeners.forEach((listener) => listener());
  /** 다른 탭이 방금 바꾼 내용을 덮어쓰지 않도록 쓰기 직전에 저장값을 다시 읽는다. */
  const latest = () => (getSnapshot().problem === "unsaved" ? getSnapshot() : read()).groups;

  return {
    getSnapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    update(edit: (groups: Groups) => WatchGroup[]) {
      const groups = edit(latest());
      let problem: WatchlistSnapshot["problem"] = null;
      try {
        getStorage().setItem(STORAGE_KEY, JSON.stringify(groups));
      } catch {
        problem = "unsaved";
      }
      snapshot = { groups, problem };
      emit();
    },
    /** 다른 탭에서 저장값이 바뀌었을 때 다시 읽는다. */
    reload() {
      snapshot = null;
      emit();
    },
  };
}
