"use client";
import type { ReactElement, ReactNode } from "react";
import type { PaginationStatus } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { ClosedRows } from "@/components/page-kit/ClosedRow";
import { outlineButton } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import { wholeDay } from "./bits";

const DAY_MS = 86_400_000;

/**
 * Rows under the day they belong to, each day once, the newest first. The books keep their days in UTC.
 * The entries of a period come in the order they were written, so a backdated one can stand far from its own day.
 */
export function ByDay<Row>({ rows, at, children }: Readonly<{
  rows: readonly Row[];
  at: (row: Row) => number;
  /** Keyed by the row's own id, so that an open row stays open when a newer one arrives above it. */
  children: (row: Row) => ReactElement;
}>) {
  const { locale } = useLanguage();
  const days = new Map<number, Row[]>();
  for (const row of rows) {
    const day = Math.floor(at(row) / DAY_MS);
    days.set(day, [...(days.get(day) ?? []), row]);
  }
  return (
    <>
      {[...days].sort(([one], [other]) => other - one).map(([day, ofDay]) => (
        <section key={day}>
          <h2 className="mb-1.5 px-1 font-bold text-muted-foreground">{wholeDay(locale, day * DAY_MS)}</h2>
          <ClosedRows>{ofDay.map((row) => children(row))}</ClosedRows>
        </section>
      ))}
    </>
  );
}

/** A list that was read to its end and has nothing in it. */
export function NothingHere({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <div className="border-y px-1 py-8">
      <p className="text-[1.0625rem] font-extrabold">{title}</p>
      <p className="text-muted-foreground">{children}</p>
    </div>
  );
}

/** Whether there is more of a list, and a way to it. It says "all" only once the server has sent the last page. */
export function ListEnd({ status, found, onMore, testIds: [more, all] }: Readonly<{
  status: PaginationStatus;
  found: boolean;
  onMore: () => void;
  testIds: readonly [more: string, all: string];
}>) {
  const { t } = useLanguage();
  if (status === "Exhausted") {
    return <p data-testid={all} className="px-1 text-muted-foreground">{t("JourAllShown")}</p>;
  }
  return (
    <div className="space-y-3 px-1">
      {!found && <p className="text-muted-foreground">{t("JourKeepLooking")}</p>}
      <button
        type="button"
        data-testid={more}
        disabled={status !== "CanLoadMore"}
        onClick={onMore}
        className={cn(outlineButton, "disabled:opacity-60")}
      >
        {t(status === "LoadingMore" ? "JourLoadingMore" : "JourMore")}
      </button>
    </div>
  );
}
