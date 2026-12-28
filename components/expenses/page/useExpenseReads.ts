import { useEffect, useMemo, useState } from "react";
import { usePaginatedQuery, type PaginationStatus } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { Expense } from "./expenseView";

const PAGE = 100;
/** Read without being asked. The server answers oldest first, so the newest expense is on the last page. */
const AUTO_PAGES = 5;

export type ExpenseReads = Readonly<{
  rows: readonly Expense[];
  /** False until there is something to show: every page, or as many as are read without being asked. */
  settled: boolean;
  /** Every page was read. Only then is a count whole, and is "none" known. */
  whole: boolean;
  /** More is on its way. */
  reading: boolean;
  readMore: () => void;
  /** The same read, for a row that the address names. */
  paging: { status: PaginationStatus; loadMore: (count: number) => void; batchSize: number };
}>;

const arrived = (status: PaginationStatus) => status === "CanLoadMore" || status === "Exhausted";

/** The expenses, page after page. `seesCars`: a car's cost is never kept in view for someone who may not see it. */
export function useExpenseReads(orgId: Id<"organizations">, seesCars: boolean): ExpenseReads {
  const { results, status, loadMore } = usePaginatedQuery(api.expenses.list, { orgId }, { initialNumItems: PAGE });
  const [read, setRead] = useState({ status, pages: arrived(status) ? 1 : 0, limit: AUTO_PAGES });
  if (read.status !== status)
    // Convex starts over when its place in the list is lost: nothing has arrived then.
    setRead(
      status === "LoadingFirstPage"
        ? { status, pages: 0, limit: AUTO_PAGES }
        : { ...read, status, pages: read.pages + (arrived(status) ? 1 : 0) },
    );

  const wanted = read.pages < read.limit;
  useEffect(() => {
    if (status === "CanLoadMore" && wanted) loadMore(PAGE);
  }, [status, wanted, results, loadMore]);

  const rows = useMemo(() => (seesCars ? results : results.filter(({ vehicleId }) => !vehicleId)), [results, seesCars]);
  const whole = status === "Exhausted";
  return {
    rows,
    settled: whole || (status !== "LoadingFirstPage" && read.pages >= AUTO_PAGES),
    whole,
    reading: !whole && (status !== "CanLoadMore" || wanted),
    readMore: () => setRead((before) => ({ ...before, limit: before.pages + AUTO_PAGES })),
    paging: { status, loadMore, batchSize: PAGE },
  };
}
