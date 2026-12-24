"use client";
import { useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { usePaginatedQuery } from "convex/react";
import { counted, type Wording } from "@/components/dashboard/showroom/wording";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { mainButton, outlineButton, panel } from "@/components/page-kit/styles";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useHighlightRow } from "@/hooks/useHighlightRow";
import { cn } from "@/lib/utils";
import { RowBones } from "./CustomerBoundary";
import { CustomerRows, OwingRows, type ListShared } from "./CustomerList";
import { CustomerNow } from "./CustomerNow";
import { CustomerTools, showsFor, type Show } from "./CustomerTools";
import { useAsOf, useCustomerSearch, useOneCustomer, useTotals } from "./customerReads";
import type { RowActions } from "./CustomerRow";
import type { Access } from "./customerView";

const PAGE = 25;

function AddButtons({ main, onAdd, onImport, said: { t } }: Readonly<{ main: boolean; onAdd: () => void; onImport: () => void; said: Wording }>) {
  return (
    <div className="flex flex-wrap gap-2.5">
      <button type="button" onClick={onAdd} className={main ? mainButton : outlineButton}>
        {t("AddCustomer")}
      </button>
      <button type="button" onClick={onImport} className={outlineButton}>
        {t("FolkFromExcel")}
      </button>
    </div>
  );
}

function EmptyBook({ add, said: { t }, children }: Readonly<{ add: boolean; said: Wording; children: ReactNode }>) {
  return (
    <section aria-labelledby="customers-empty" className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
      <h2 id="customers-empty" className="text-balance text-[1.5625rem] font-extrabold leading-[1.35] @min-[640px]:text-[2.125rem]">
        {t("FolkEmpty")}
      </h2>
      <p className="mb-5 mt-2 max-w-[60ch] text-muted-foreground">{t(add ? "FolkEmptyNote" : "FolkEmptyLook")}</p>
      {children}
    </section>
  );
}

/** Everyone in the book: who owes us now, then the people, found by name, number or filter. */
export function CustomerBook({ orgId, access, said, actions, onAdd, onImport }: Readonly<{
  orgId: Id<"organizations">;
  access: Access;
  said: Wording;
  actions: RowActions;
  onAdd: () => void;
  onImport: () => void;
}>) {
  const { t } = said;
  const asOf = useAsOf();
  const { results, status, loadMore } = usePaginatedQuery(api.customers.list, { orgId }, { initialNumItems: PAGE });
  const totals = useTotals(orgId, asOf);
  const search = useCustomerSearch(orgId);
  const [chosen, setChosen] = useState<Show>("all");

  const book = totals.value === "failed" ? undefined : totals.value;
  const owing = access.money ? book?.owing : undefined;
  const shows = showsFor(access, Boolean(owing));
  const show = shows.includes(chosen) ? chosen : "all";
  const loading = status === "LoadingFirstPage";
  const plain = !search.on && show === "all";

  const linked = useSearchParams().get("highlightId");
  const away = Boolean(linked) && !loading && !results.some(({ _id }) => _id === linked);
  const one = useOneCustomer(orgId, away ? linked : null);
  const pinned = plain && away && one.customer !== "failed" ? (one.customer ?? null) : null;
  const highlightedId = useHighlightRow({
    // Only rows that are on the page can be scrolled to.
    rows: plain ? [...(pinned ? [pinned] : []), ...results] : [],
    getId: ({ _id }) => _id,
  });

  // A page of the list can come back empty with more behind it, so only the end of the book proves it empty.
  const empty = status === "Exhausted" && results.length === 0;
  // An empty book needs no money panel, unless somebody who was removed still owes or that is not known.
  const now = access.money && !(empty && (!owing || (owing.complete && owing.customers === 0)));
  const shared: ListShared = { orgId, asOf, access, said, actions };
  const add = (main: boolean) => access.add && <AddButtons main={main} onAdd={onAdd} onImport={onImport} said={said} />;

  let list = (
    <CustomerRows
      {...shared}
      customers={results}
      pinned={pinned}
      show={show}
      highlightedId={highlightedId}
      total={book?.customers}
      more={status === "Exhausted" ? null : { busy: status === "LoadingMore", load: () => loadMore(PAGE) }}
    />
  );
  if (loading) list = <RowBones />;
  // Totals that are only a part name too few people. The customers read so far are then judged one by one.
  if (!search.on && show === "owe" && book && owing?.complete) list = <OwingRows {...shared} owing={owing} currency={book.currency} />;
  if (search.on) {
    list =
      search.found === "failed" ? (
        <div role="alert" className={cn(panel, "px-[18px] py-[22px]")}>
          <p className="font-bold">{t("FolkSearchFailed")}</p>
          <button type="button" onClick={search.retry} className={cn(outlineButton, "mt-3")}>
            {t("WorkRetry")}
          </button>
        </div>
      ) : !search.found || (!search.settled && search.found.length === 0) ? (
        <p role="status" className="text-[0.9375rem] text-muted-foreground">{t("WorkFinding")}</p>
      ) : (
        <CustomerRows
          {...shared}
          customers={search.found}
          pinned={null}
          show={show}
          searching={search.settled ? "found" : "looking"}
          highlightedId={null}
          total={undefined}
          more={null}
        />
      );
  }

  return (
    <PageFrame>
      {/* The status is not shown: it lets the browser swarm tell a whole answer ("Exhausted") from a failed, cut short or running one. */}
      <div data-testid="customers-results" data-customers-status={search.on ? search.status : status} className="space-y-7">
        {totals.reader}
        {search.reader}
        {one.reader}
        <PageHead
          title={t("FolkTitle")}
          note={!access.money && book && !empty ? counted(said, "FolkHave", book.customers) : t("FolkNote")}
          action={!empty && add(!access.money || Boolean(owing?.complete && owing.customers === 0))}
        />
        {loading && <p role="status" className="sr-only">{t("FolkLoading")}</p>}
        {now && (
          <CustomerNow totals={totals} orgId={orgId} asOf={asOf} said={said} onOpen={actions.open} onShowAll={() => { search.setTyped(""); setChosen("owe"); }} />
        )}
        {empty ? (
          <EmptyBook add={access.add} said={said}>{add(true)}</EmptyBook>
        ) : (
          <div className="space-y-5">
            <CustomerTools search={search} shows={shows} show={show} onShow={setChosen} said={said} />
            {plain && away && one.customer === "failed" && (
              <p role="alert" className="font-bold text-(--show-amber-text)">{t("FolkLinkFailed")}</p>
            )}
            {list}
          </div>
        )}
      </div>
    </PageFrame>
  );
}
