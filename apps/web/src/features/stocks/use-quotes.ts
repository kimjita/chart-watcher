import { useEffect, useState } from "react";
import { getQuotes } from "@/lib/api";
import { subscribeQuotes } from "@/lib/quote-stream";
import { mergeQuotes, type QuoteMap } from "./quotes";
import { useResource } from "./use-resource";

/** WebSocket이 끊긴 동안 놓친 시세를 메우는 재조회 주기 */
export const REFRESH_MS = 60_000;

export function useQuotes(codes: string[]) {
  const key = [...new Set(codes)].sort().join(",");
  const [quotes, setQuotes] = useState<QuoteMap>({});

  const { loading, error } = useResource(
    key || null,
    async (signal) => {
      const loaded = await getQuotes(key.split(","), signal);
      setQuotes((current) => mergeQuotes(current, loaded));
      return true;
    },
    REFRESH_MS,
  );

  useEffect(() => {
    if (!key) return;
    return subscribeQuotes(key.split(","), (quote) => setQuotes((current) => mergeQuotes(current, [quote])));
  }, [key]);

  return { quotes, loading, error };
}
