"use client";
import { useState, type ReactNode } from "react";
import { counted } from "@/components/dashboard/showroom/wording";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { outlineButton } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { OrderRowItem, type OrdersPage } from "./OrderRowItem";
import { isNamed, leftOf, priceOf, type Row } from "./orderRows";
import { totalText, type Said } from "./orderWords";

const PLACES = ["coming", "here", "open"] as const;
type Place = (typeof PLACES)[number];
const SHOWS = ["all", ...PLACES] as const;
type Show = (typeof SHOWS)[number];

const pressed = "aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)";
/** Lines shown at once in a closed row. The rest come on asking, never in a scroller. */
const PAGE = 20;

/** "39,000 JOD left to pay". Nothing when one of the amounts is missing: the rest is not the total. */
function groupTotal(place: Place, rows: readonly Row[], said: Said): string | null {
  const amounts = rows.map((row) => (row.kind === "order" ? priceOf(row.order, said.currency) : leftOf(row.account)));
  const amount = totalText(said, amounts);
  return amount && interpolate(said.t(place === "open" ? "OrdLeft" : "OrdAgreed"), { amount });
}

/** Every order and account by where it stands, with a search and four ways to narrow it. */
export function OrderLists({ rows, read, page, costs }: Readonly<{
  rows: readonly Row[];
  /** Which of the two lists were read. No number is shown for one that was not. */
  read: { orders: boolean; accounts: boolean };
  page: OrdersPage;
  /** What suppliers owe us: a closed row of its own, over the finished orders. */
  costs: ReactNode;
}>) {
  const { said } = page;
  const { t } = said;
  const [search, setSearch] = useState("");
  const [show, setShow] = useState<Show>("all");
  const words = search.trim();
  const found = words ? rows.filter((row) => isNamed(row, words)) : rows;
  const at = (place: Row["place"]) => found.filter((row) => row.place === place);
  const groups = PLACES.filter((place) => show === "all" || show === place)
    .map((place) => ({ place, rows: at(place) }))
    .filter((group) => group.rows.length > 0);
  const done = at("done");
  const whole = read.orders && read.accounts;
  const known: Record<Show, boolean> = { all: whole, coming: read.orders, here: read.orders, open: read.accounts };
  const openCount = (one: Show) => rows.filter(({ place }) => place !== "done" && (one === "all" || place === one)).length;
  // A name that is only among the finished orders opens them.
  const onlyDone = Boolean(words) && groups.length === 0 && done.length > 0;
  const nothing = words ? "OrdNoMatch" : "OrdNoneHere";

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2.5 border-b pb-3.5">
        <input
          type="search"
          aria-label={t("OrdSearch")}
          placeholder={t("OrdSearch")}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          className="min-h-11 min-w-0 flex-[1_1_230px] rounded-full border border-input bg-(--show-page) px-[18px] py-1.5 placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-(--show-accent-text) @min-[640px]:max-w-[340px]"
        />
        <fieldset className="flex min-w-0 flex-wrap gap-2">
          <legend className="sr-only">{t("OrdFilter")}</legend>
          {SHOWS.map((one) => (
            <button key={one} type="button" aria-pressed={show === one} onClick={() => setShow(one)} className={cn(outlineButton, pressed, "gap-2 px-4")}>
              {/* The space is for whoever hears the name: "All 4", not "All4". */}
              {t(`OrdShow_${one}`)}{" "}
              {known[one] && <span className="font-medium opacity-70">{openCount(one)}</span>}
            </button>
          ))}
        </fieldset>
      </div>
      {groups.map(({ place, rows: group }) => (
        <section key={place} aria-labelledby={`orders-${place}`} className="mt-7">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 border-b pb-2">
            <h2 id={`orders-${place}`} className="text-[1.0625rem] font-extrabold">
              {t(`OrdGroup_${place}`)} <span className="font-medium text-muted-foreground">{group.length}</span>
            </h2>
            <p className="text-[0.9375rem] text-muted-foreground">{groupTotal(place, group, said)}</p>
          </div>
          <ul>
            {group.map((row) => (
              <OrderRowItem key={row.key} row={row} page={page} />
            ))}
          </ul>
        </section>
      ))}
      {groups.length === 0 && !onlyDone && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-b py-6">
          {/* Nothing found in the part that was read is not nothing. */}
          <output>{t(whole || (!words && known[show]) ? nothing : "OrdNoneRead")}</output>
          {(words || show !== "all") && (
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
          )}
        </div>
      )}
      <ClosedRows className="mt-9">
        {costs}
        {read.accounts && (
          <ClosedRow
            key={onlyDone ? "found" : "rest"}
            startOpen={onlyDone}
            title={t("OrdDone")}
            summary={done.length > 0 ? counted(said, "OrdAccounts", done.length) : t(words ? "WorkNoMatch" : "OrdDoneNone")}
          >
            <p className="text-muted-foreground">{t("OrdDoneNote")}</p>
            <ShortList lines={done} more={t("OrdShowMore")}>
              {(row) => <OrderRowItem key={row.key} row={row} page={page} />}
            </ShortList>
          </ClosedRow>
        )}
      </ClosedRows>
    </div>
  );
}

/** A long list, twenty at a time. */
export function ShortList<T>({ lines, more, children }: Readonly<{
  lines: readonly T[];
  more: string;
  children: (line: T) => ReactNode;
}>) {
  const [shown, setShown] = useState(PAGE);
  if (lines.length === 0) return null;
  return (
    <>
      <ul className="border-t">{lines.slice(0, shown).map(children)}</ul>
      {lines.length > shown && (
        <button type="button" onClick={() => setShown((count) => count + PAGE)} className={outlineButton}>{more}</button>
      )}
    </>
  );
}
