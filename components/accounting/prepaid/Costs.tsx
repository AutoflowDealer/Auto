/** One row for each cost, those that finished, and the comparison with the books. */
import { counted } from "@/components/dashboard/showroom/wording";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { Fact, facts, MinorAmount, MoneyLine } from "../page/MoneyLine";
import type { Said } from "../page/said";
import { CostDetails } from "./CostDetails";
import { booked, differences, isUnchecked, monthOf, nameOf, saidSums, standingOf } from "./prepaidView";
import { rowId } from "./PrepaidNow";
import type { PrepaidReads, Schedule } from "./usePrepaidReads";

type Shared = Readonly<{
  orgId: Id<"organizations">;
  said: Said;
  manages: boolean;
  /** The costs with a correction that had no clear answer. */
  unanswered: ReadonlySet<string>;
  onCorrect: (row: Schedule) => void;
}>;

/** More months than this do not fit side by side on a phone. */
const MOST_BARS = 24;

/** Green is what is done, as on the other pages. */
const DONE = "bg-[#2c664c] dark:bg-[#93d3b2]";

/** The months counted and left, for the eye: the words beside it say the same. */
function Months({ done, all }: Readonly<{ done: number; all: number }>) {
  if (all > MOST_BARS) {
    return (
      <span aria-hidden className="mt-1.5 block h-3.5 max-w-sm overflow-hidden rounded-[5px] bg-(--show-idle)">
        <span className={cn("block h-full", DONE)} style={{ width: `${(Math.min(done, all) / all) * 100}%` }} />
      </span>
    );
  }
  return (
    <span aria-hidden className="mt-1.5 flex max-w-sm gap-1">
      {Array.from({ length: all }, (_, month) => (
        <span key={month} className={cn("h-3.5 min-w-0 flex-1 rounded-[5px]", month < done ? DONE : "bg-(--show-idle)")} />
      ))}
    </span>
  );
}

function Cost({ row, unanswered, ...shared }:Shared & Readonly<{ row: Schedule }>) {
  const { said } = shared;
  const { t } = said;
  const standing = standingOf(row);
  return (
    <li id={rowId(row._id)}>
      <ClosedRow
        group="prepaid"
        line={
          <MoneyLine
            name={nameOf(said, row)}
            small={
              <>
                {row.expenseVendor && <bdi className="block">{row.expenseVendor}</bdi>}
                {counted(said, "AheadMonths", row.termMonths, { done: row.monthsRecognized })}
                {" · "}
                {interpolate(t("AheadFrom"), { month: monthOf(said, row.startYearMonth) })}
                <Months done={row.monthsRecognized} all={row.termMonths} />
              </>
            }
            state={{ tone: standing.tone, words: t(standing.key) }}
          >
            {row.status === "ACTIVE" && row.remainingMinor !== null && (
              <>
                <MinorAmount amount={{ minor: row.remainingMinor, currency: row.currency }} said={said} />{" "}
                <small className="text-sm font-medium text-muted-foreground">{t("AheadLeftSmall")}</small>
              </>
            )}
            {isUnchecked(row) && standing.key !== "AheadIsUnchecked" && <small className="text-sm font-medium">{t("AheadIsUnchecked")}</small>}
          </MoneyLine>
        }
      >
        <CostDetails row={row} unanswered={unanswered.has(row._id)} {...shared} />
      </ClosedRow>
    </li>
  );
}

export function Costs({ rows, ...shared }: Shared & Readonly<{ rows: readonly Schedule[] }>) {
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby="prepaid-costs" className="space-y-3">
      <h2 id="prepaid-costs" className="text-xl font-extrabold">{shared.said.t("AheadList")}</h2>
      <ul className="border-t">{rows.map((row) => <Cost key={row._id} row={row} {...shared} />)}</ul>
    </section>
  );
}

/** The lines while they are being read. The panel above says so in words. */
export function CostsReading() {
  return (
    <div aria-hidden className="border-t">
      {["w-1/3", "w-2/5", "w-1/4"].map((width) => (
        <div key={width} className="flex min-h-14 items-center justify-between gap-4 border-b px-1 py-3">
          <div className={cn(skeletonBar, "h-4", width)} />
          <div className={cn(skeletonBar, "h-4 w-24")} />
        </div>
      ))}
    </div>
  );
}

function Comparison({ reads, said, onRetry }: Readonly<{ reads: PrepaidReads; said: Said; onRetry: () => void }>) {
  const { t } = said;
  const sides = booked(reads);
  const differ = differences(sides ?? []);
  const byHand = sides?.some(({ here, books }) => here !== books);
  const summary = () => {
    if (reads.books.state === "failed") return t("AheadBooksUnread");
    if (!sides) return t("AheadBooksReading");
    if (sides.length === 0) return t("AheadBooksNothing");
    if (differ.length > 0) return interpolate(t("AheadBooksNo"), { amount: saidSums(said, differ) });
    return t(byHand ? "AheadBooksByHand" : "AheadBooksYes");
  };
  return (
    <ClosedRow title={t("AheadBooks")} summary={summary()}>
      {reads.books.state === "failed" && (
        <button type="button" onClick={onRetry} className={outlineButton}>{t("WorkRetry")}</button>
      )}
      {sides?.map(({ currency, here, books, byHand: hand, left }) => (
        <dl key={currency} data-currency={currency} className={facts}>
          <Fact name={t("AheadThisPage")}><MinorAmount amount={{ minor: here, currency }} said={said} /></Fact>
          <Fact name={t("AheadThatAccount")}><MinorAmount amount={{ minor: books, currency }} said={said} /></Fact>
          {hand !== 0 && <Fact name={t("AheadByHand")}><MinorAmount amount={{ minor: hand, currency }} said={said} /></Fact>}
          <Fact name={t("AheadDifference")}><MinorAmount amount={{ minor: left, currency }} said={said} /></Fact>
        </dl>
      ))}
    </ClosedRow>
  );
}

export function ClosedParts({ finished, reads, onRetry, ...shared }: Shared & Readonly<{
  finished: readonly Schedule[];
  reads: PrepaidReads;
  onRetry: () => void;
}>) {
  const { said } = shared;
  return (
    <ClosedRows>
      {finished.length > 0 && (
        <ClosedRow title={said.t("AheadFinished")} summary={counted(said, "AheadCosts", finished.length)}>
          <ul className="border-t">{finished.map((row) => <Cost key={row._id} row={row} {...shared} />)}</ul>
        </ClosedRow>
      )}
      <Comparison reads={reads} said={said} onRetry={onRetry} />
    </ClosedRows>
  );
}
