import { useCallback, useEffect, useRef, useState } from "react";
import { usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { MoneySurfaceErrorBoundary } from "../MoneySurfaceErrorBoundary";
import type { PartnerPages } from "./partnersView";

type Asked = Readonly<{ orgId: Id<"organizations">; onPages: (pages: PartnerPages) => void }>;
const FIRST = 100;
const NEXT = 75;

const isSame = (one: PartnerPages, two: PartnerPages) =>
  one.state === "ready" && two.state === "ready"
    ? one.more === two.more && one.reading === two.reading && one.rows.length === two.rows.length && one.rows.every((row, at) => row === two.rows[at])
    : one.state === two.state && one.state === "loading";

/** Reads the partners and hands them up. It draws nothing, and throws while rendering when the read fails. */
function Reader({ orgId, onPages }: Asked) {
  const { results, status, loadMore } = usePaginatedQuery(api.partnerEquity.list, { orgId }, { initialNumItems: FIRST });
  const latest = useRef(loadMore);
  useEffect(() => {
    latest.current = loadMore;
    if (status === "LoadingFirstPage") onPages({ state: "loading" });
    else {
      onPages({
        state: "ready", rows: results, more: status !== "Exhausted", reading: status === "LoadingMore", loadMore: () => latest.current(NEXT),
      });
    }
  });
  return null;
}

/** The partners, and the reader that fills them: put `reader` on the page. */
export function usePartnerPages(orgId: Id<"organizations">) {
  const [pages, setPages] = useState<PartnerPages>({ state: "loading" });
  const [attempt, setAttempt] = useState(0);
  // The same answer keeps the same state: the reader hands its list up after every render.
  const onPages = useCallback((next: PartnerPages) => setPages((last) => (isSame(last, next) ? last : next)), []);
  const retry = () => {
    setPages({ state: "loading" });
    setAttempt((last) => last + 1);
  };
  const reader = (
    <MoneySurfaceErrorBoundary key={attempt} fallback={null} onError={() => setPages({ state: "failed", retry })}>
      <Reader orgId={orgId} onPages={onPages} />
    </MoneySurfaceErrorBoundary>
  );
  return { pages, reader };
}
