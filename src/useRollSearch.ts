import { useEffect, useMemo, useState } from "react";
import type { EventRow } from "../supabase/functions/mesa/dice.ts";
import { db } from "./api";
import { groupRolls } from "./rollHistory";
import type { useFilters } from "./RollTools";

type Page = {
  key: string;
  rows: EventRow[];
  next: number | null;
  failed?: boolean;
};

// Only load more candidates if the original dice engine has filtered out
// enough rows to leave this page short. Never infer success from SQL.
export function useRollSearch(
  history: boolean,
  events: EventRow[],
  filters: ReturnType<typeof useFilters>,
) {
  const key = history && filters.active && !filters.criteria.collective ? filters.query : "";
  const [page, setPage] = useState<Page>();
  const [limit, setLimit] = useState(30);
  const found = key && page?.key === key ? page : undefined;
  const rows = useMemo(() => {
    if (!history) return [];
    // The live stream may already include a more recent version than the page.
    const groups = groupRolls(found ? [...events, ...found.rows] : events);
    return key ? groups.filter(filters.match) : groups;
  }, [history, events, found, key]);
  const need = !!key && !found?.failed &&
    (!found || (found.next !== null && rows.length < limit));
  const cursor = found?.next ?? null;
  useEffect(() => {
    setLimit(30);
    setPage(undefined);
  }, [key]);
  useEffect(() => {
    if (!need) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const timeout = window.setTimeout(() => controller.abort(), 15000);
      try {
        const { data, error } = await db!.rpc("roll_search", {
          p_filters: JSON.parse(key),
          p_before: cursor,
        }).abortSignal(controller.signal);
        if (cancelled) return;
        if (error || !Array.isArray(data?.events)) throw Error();
        setPage({
          key,
          rows: [...found?.rows ?? [], ...data.events],
          next: data.next,
        });
      } catch {
        if (!cancelled) {
          setPage({ key, rows: found?.rows ?? [], next: cursor, failed: true });
        }
      } finally {
        clearTimeout(timeout);
      }
    }, cursor ? 0 : 160);
    let cancelled = false;
    return () => {
      cancelled = true;
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, cursor, need, found]);
  function more() {
    if (found?.failed) {
      setPage(cursor ? { ...found, failed: false } : undefined);
    } else setLimit((n) => n + 30);
  }
  return {
    groups: key ? rows.slice(0, limit) : rows,
    loading: need,
    failed: found?.failed,
    more,
    hasMore: !!found &&
      (found.failed || found.next !== null || rows.length > limit),
  };
}
