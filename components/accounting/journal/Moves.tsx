"use client";
import { usePaginatedQuery } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { skeletonBar } from "@/components/page-kit/styles";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useOrgSettings } from "@/hooks/useOrgSettings";
import { dateInputEndToUtcMs, dateInputToUtcMs } from "@/lib/dateInput";
import { formatMoneyAmount, formatMoneyDisplay } from "@/lib/moneyDisplay";
import { reportDatesProblem } from "@/lib/reportRange";
import { cn } from "@/lib/utils";
import { ReportDatesAlert } from "../ReportDatesAlert";
import {
  enrichedDescription,
  isArabicLedgerDescription,
  legacyArabicDescription,
  translatedKey,
  type LedgerTransaction,
} from "../transactionRegisterText";
import { field, Labelled, pressable } from "./bits";
import { ByDay, ListEnd, NothingHere } from "./ByDay";
import { Reading } from "./Reading";

/** Two days as the fields hold them, and whether the list is held to them. */
export type MoveDates = Readonly<{ from: string; to: string; on: boolean }>;

/** What came in and went out, the newest day first. It has no totals: the server sends none, and this list is cut. */
export function Moves({ orgId, dates, onDates, carPurchasesHidden }: Readonly<{
  orgId: Id<"organizations">;
  dates: MoveDates;
  onDates: (dates: MoveDates) => void;
  carPurchasesHidden: boolean;
}>) {
  const { t } = useLanguage();
  // UTC boundaries, matching how transactions are dated: see lib/dateInput.ts.
  const from = dates.on ? dateInputToUtcMs(dates.from) : undefined;
  const to = dates.on ? dateInputEndToUtcMs(dates.to) : undefined;
  // SCRUM-1210: the server ignores a range with a missing date, so a broken one must not be sent at all.
  const problem = from !== undefined && to !== undefined ? reportDatesProblem(from, to) : null;
  return (
    <>
      <div className="flex flex-wrap items-end gap-3">
        <button type="button" aria-pressed={dates.on} onClick={() => onDates({ ...dates, on: !dates.on })} className={pressable}>
          {t("JourPickDates")}
        </button>
        {dates.on &&
          (["from", "to"] as const).map((end) => (
            <Labelled key={end} label={t(end === "from" ? "JourFrom" : "JourTo")} className="w-full @min-[480px]:w-44">
              {(own) => (
                <input
                  {...own}
                  type="date"
                  value={dates[end]}
                  onChange={(event) => onDates({ ...dates, [end]: event.target.value })}
                  className={field}
                />
              )}
            </Labelled>
          ))}
      </div>
      <ReportDatesAlert problem={problem} />
      {carPurchasesHidden && <p className="text-muted-foreground">{t("JourNoCarPurchases")}</p>}
      {!problem && (
        <LoadBoundary key={`${from}/${to}`} failed={t("JourMovesUnread")}>
          <MoveList orgId={orgId} startDate={from} endDate={to} />
        </LoadBoundary>
      )}
    </>
  );
}

function MoveList({ orgId, startDate, endDate }: Readonly<{
  orgId: Id<"organizations">;
  startDate: number | undefined;
  endDate: number | undefined;
}>) {
  const { t, locale } = useLanguage();
  const settings = useOrgSettings();
  const { results, status, loadMore } = usePaginatedQuery(
    api.transactions.list,
    { orgId, startDate, endDate },
    { initialNumItems: 100 },
  );
  if (status === "LoadingFirstPage") return <Reading label={t("Loading")} />;
  if (status === "Exhausted" && results.length === 0) {
    return <NothingHere title={t("JourNoMoves")}>{t(startDate === undefined ? "JourNoneYet" : "JourNoneInDates")}</NothingHere>;
  }
  const currency = settings === undefined ? undefined : settings?.currency || null;
  return (
    <div className="space-y-6">
      <ByDay rows={results} at={(move) => move.date}>
        {(move) => <Move key={move._id} move={move} currency={currency} said={{ t, locale }} />}
      </ByDay>
      <ListEnd status={status} found={results.length > 0} onMore={() => loadMore(100)} testIds={["moves-load-more-btn", "moves-all-loaded"]} />
    </div>
  );
}

function wordsFor(move: LedgerTransaction, locale: Wording["locale"]): string {
  const built = enrichedDescription(move, locale);
  if (built) return built;
  if (locale !== "ar" || isArabicLedgerDescription(move.description)) return move.description;
  return legacyArabicDescription(move) ?? move.description;
}

function Move({ move, currency, said: { t, locale } }: Readonly<{
  move: LedgerTransaction;
  /** The dealership's own. Undefined while it is being read, null for someone who may not read it. */
  currency: string | null | undefined;
  said: Wording;
}>) {
  const kind = translatedKey(t, `TransactionCategory_${move.category}`, move.category.replaceAll("_", " "));
  return (
    <div data-testid="move-row" className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 border-b px-1 py-3 [overflow-wrap:anywhere]">
      <div className="min-w-0">
        <p className="text-[1.0625rem] font-extrabold"><bdi dir="auto">{wordsFor(move, locale) || kind}</bdi></p>
        <p className="text-[0.9375rem] text-muted-foreground">
          {t(move.type === "IN" ? "JourCameIn" : "JourWentOut")} · {kind}
        </p>
      </div>
      <p className="text-end font-extrabold">
        {currency === undefined ? (
          <span aria-hidden className={cn(skeletonBar, "block h-4 w-20")} />
        ) : (
          <bdi dir="ltr">
            {move.type === "IN" ? "+" : "-"}
            {/* The number as it is recorded, when its currency cannot be read: no currency has more than three places. */}
            {currency ? formatMoneyDisplay(move.amount, currency, locale) : formatMoneyAmount(move.amount, "", 3)}
          </bdi>
        )}
      </p>
    </div>
  );
}
