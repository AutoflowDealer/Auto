import { useCallback, useEffect, useRef, useState } from "react";
import { usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { MoneySurfaceErrorBoundary } from "../MoneySurfaceErrorBoundary";
import { LISTED, type ChequeList, type Listed, type Lists, type Status } from "./chequesView";

type OrgId = Id<"organizations">;
const AT_ONCE = 50;

/** The cheques of one status, earliest date first. Throws while rendering when it fails. */
export function useChequePages(orgId: OrgId, status: Status, atOnce: number): Exclude<ChequeList, { state: "failed" }> {
  const { results, status: reading, loadMore } = usePaginatedQuery(api.collections.listCheques, { orgId, status }, { initialNumItems: atOnce });
  if (reading === "LoadingFirstPage") return { state: "loading" };
  return { state: "ready", rows: results, more: reading !== "Exhausted", reading: reading === "LoadingMore", loadMore: () => loadMore(atOnce) };
}

const isSame = (one: ChequeList, two: ChequeList) =>
  one.state === "ready" && two.state === "ready"
    ? one.more === two.more && one.reading === two.reading && one.rows.length === two.rows.length && one.rows.every((row, at) => row === two.rows[at])
    : one.state === two.state && one.state === "loading";

type OnList = (status: Listed, list: ChequeList) => void;

/** Reads one list and hands it up. It draws nothing. */
function Reader({ orgId, status, onList }: Readonly<{ orgId: OrgId; status: Listed; onList: OnList }>) {
  const list = useChequePages(orgId, status, AT_ONCE);
  const latest = useRef(list);
  useEffect(() => {
    latest.current = list;
    const loadMore = () => {
      if (latest.current.state === "ready") latest.current.loadMore();
    };
    onList(status, list.state === "ready" ? { ...list, loadMore } : list);
  });
  return null;
}

/** Each list stands in a boundary of its own, so that one which fails leaves the other two standing. */
function GuardedReader({ onList, ...asked }: Readonly<{ orgId: OrgId; status: Listed; onList: OnList }>) {
  const [attempt, setAttempt] = useState(0);
  const { status } = asked;
  const retry = () => {
    onList(status, { state: "loading" });
    setAttempt((last) => last + 1);
  };
  return (
    <MoneySurfaceErrorBoundary key={attempt} fallback={null} onError={() => onList(status, { state: "failed", retry })}>
      <Reader {...asked} onList={onList} />
    </MoneySurfaceErrorBoundary>
  );
}

/** The three lists of the page, and the readers that fill them: put `readers` on the page. */
export function useChequeLists(orgId: OrgId) {
  const [lists, setLists] = useState<Lists>({ HELD: { state: "loading" }, RETURNED: { state: "loading" }, DEPOSITED: { state: "loading" } });
  const onList = useCallback<OnList>(
    // The same answer keeps the same state: a reader hands its list up after every render.
    (status, list) => setLists((before) => (isSame(before[status], list) ? before : { ...before, [status]: list })),
    [],
  );
  return { lists, readers: LISTED.map((status) => <GuardedReader key={status} orgId={orgId} status={status} onList={onList} />) };
}
