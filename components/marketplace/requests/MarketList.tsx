"use client";
import { useState } from "react";
import { outlineButton } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import { MarketRowItem, type RowPage } from "./MarketRow";
import { groupsOf, isShown, matches, SHOWS, type MarketRow, type Show } from "./marketRows";

const pressed = "aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)";
const SHOW_NAMES: Record<Show, string> = {
  all: "WorkAll",
  waiting: "SoukShow_waiting",
  trade: "SoukShow_trade",
  answered: "SoukShow_answered",
};

/** Everyone in one list, whoever waits first, with a search and four ways to narrow it. */
export function MarketList({ rows, whole, page }: Readonly<{
  rows: readonly MarketRow[];
  /** Both lists were read to their end. Without that no number is shown: it would look like all of them. */
  whole: boolean;
  page: RowPage;
}>) {
  const { t } = page.said;
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<Show>("all");
  const words = search.trim();
  const shown = rows.filter((row) => isShown(row, show) && matches(row, words));
  const groups = groupsOf(shown);
  const emptyLabel = words ? "WorkNoMatch" : "SoukNoneHere";
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2.5 border-b pb-3.5">
        <input
          type="search"
          aria-label={t("SoukSearch")}
          placeholder={t("SoukSearch")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="min-h-11 min-w-0 flex-[1_1_230px] rounded-full border border-input bg-(--show-page) px-[18px] py-1.5 placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text) @min-[640px]:max-w-[340px]"
        />
        <fieldset className="flex min-w-0 flex-wrap gap-2">
          <legend className="sr-only">{t("WorkShow")}</legend>
          {SHOWS.map((one) => (
            <button key={one} type="button" aria-pressed={show === one} onClick={() => setShow(one)} className={cn(outlineButton, pressed, "gap-2 px-4")}>
              {/* The space is for whoever hears the name: "All 4", not "All4". */}
              {t(SHOW_NAMES[one])}{" "}
              {whole && <span className="font-medium opacity-70">{rows.filter((row) => isShown(row, one)).length}</span>}
            </button>
          ))}
        </fieldset>
      </div>
      {groups.map(({ place, rows: group }) => (
        <section key={place} aria-labelledby={`market-${place}`} className="mt-7">
          <h2 id={`market-${place}`} className="border-b pb-2 text-[1.0625rem] font-extrabold">
            {t(`SoukGroup_${place}`)} {whole && <span className="font-medium text-muted-foreground">{group.length}</span>}
          </h2>
          <ul>
            {group.map((row) => (
              <MarketRowItem key={row.key} row={row} page={page} />
            ))}
          </ul>
        </section>
      ))}
      {groups.length === 0 && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b py-6">
          {/* Nothing found among some of the requests is not nothing. */}
          <output>{t(whole ? emptyLabel : "SoukNoneRead")}</output>
          <button
            type="button"
            onClick={() => {
              setSearch("");
              setShow("all");
            }}
            className={outlineButton}
          >
            {t("WorkShowAll")}
          </button>
        </div>
      )}
    </div>
  );
}
