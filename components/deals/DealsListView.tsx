"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { interpolate } from "@/lib/i18n/interpolate";
import type { MoneyLocale } from "@/lib/moneyDisplay";
import { DealListRow } from "./DealListRow";
import { defaultFormatMinor, RowFiguresBoundary } from "./dealFigures";
import { DealsStatus } from "./DealsStatus";
import { dealMatcher, groupByTurn } from "./dealTurns";
import type { DealKind, DealRow, FormatMinor, Translate } from "./dealTypes";
import { ListBones } from "./ListBones";
import { ChoicePills, EmptyNote, SearchBox } from "./ListTools";
import { MoreRows, type Paging } from "./MoreRows";

/**
 * The deals by whose turn it is: what needs us, what waits on others, what the records do not
 * say, and apart from them the finished ones. Each deal is one line that opens the one deal page
 * (SCRUM-215). Every count is a count of the rows on the page until both sources are read whole.
 */
type KindFilter = "ALL" | DealKind;

function Group({ title, count, children }: Readonly<{ title: string; count: number; children: ReactNode }>) {
  return (
    <section aria-label={title}>
      <h2 className="flex flex-wrap items-baseline gap-x-3 border-b pb-2 text-[1.1875rem] font-extrabold">
        {title}
        <span className="text-base font-medium text-muted-foreground">{count}</span>
      </h2>
      <ul>{children}</ul>
    </section>
  );
}

export function DealsListView({ rows, paging, t, locale = "en", formatMinor = defaultFormatMinor }: Readonly<{
  /** Undefined while the first rows load. */
  rows: readonly DealRow[] | undefined;
  paging: Paging;
  t: Translate;
  locale?: MoneyLocale;
  formatMinor?: FormatMinor;
}>) {
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<KindFilter>("ALL");
  const all = useMemo(() => groupByTurn(rows ?? []), [rows]);
  const shown = useMemo(() => {
    const matches = dealMatcher(search);
    return groupByTurn((rows ?? []).filter((row) => (kind === "ALL" || row.kind === kind) && matches(row)));
  }, [rows, search, kind]);

  if (rows === undefined) return <ListBones loading={t("LoadingDeals")} withPanel />;
  if (rows.length === 0) {
    return (
      <>
        <EmptyNote title={t(paging.complete ? "DealsEmptyTitle" : "DealsEmptyLoaded")}>
          {paging.complete && t("DealsEmptyHow")}
        </EmptyNote>
        <MoreRows loaded={0} paging={paging} t={t} />
      </>
    );
  }

  // The deal, then its place in the list: another deal in the same place is a fresh row, with its own read.
  const lines = (group: readonly DealRow[]) =>
    group.map((row) => (
      <RowFiguresBoundary key={`${row.href}:${row.key}`}>
        <DealListRow row={row} t={t} locale={locale} formatMinor={formatMinor} />
      </RowFiguresBoundary>
    ));
  const searching = search.trim() !== "";
  const nothing = Object.values(shown).every((group) => group.length === 0);
  return (
    <>
      <DealsStatus groups={all} complete={paging.complete} t={t} locale={locale} />
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox label={t("SearchDeals")} hint={t("DealsSearchHint")} value={search} onChange={setSearch} />
        <ChoicePills<KindFilter>
          label={t("WorkShow")}
          value={kind}
          onChange={setKind}
          options={[
            ["ALL", t("WorkAll")],
            ["CASH", t("DealsFilterCash")],
            ["FINANCED", t("DealsFilterFinanced")],
          ]}
        />
      </div>
      {nothing && <EmptyNote title={t(paging.complete ? "DealsNoMatch" : "DealsNoMatchLoaded")} />}
      {shown.OURS.length > 0 && (
        <Group title={t("DealsGroupOurs")} count={shown.OURS.length}>{lines(shown.OURS)}</Group>
      )}
      {shown.OTHERS.length > 0 && (
        <Group title={t("DealsGroupOthers")} count={shown.OTHERS.length}>{lines(shown.OTHERS)}</Group>
      )}
      {shown.UNKNOWN.length > 0 && (
        <Group title={t("DealsGroupUnknown")} count={shown.UNKNOWN.length}>{lines(shown.UNKNOWN)}</Group>
      )}
      {shown.CLOSED.length > 0 && (
        <ClosedRows>
          {/* A search opens it: the deal someone looks for may be a finished one. */}
          <ClosedRow
            key={searching ? "searching" : "browsing"}
            startOpen={searching}
            title={t("DealsGroupClosed")}
            summary={interpolate(t("DealsClosedSummary"), { n: shown.CLOSED.length })}
          >
            <ul className="border-t">{lines(shown.CLOSED)}</ul>
          </ClosedRow>
        </ClosedRows>
      )}
      <MoreRows loaded={rows.length} paging={paging} t={t} />
    </>
  );
}
