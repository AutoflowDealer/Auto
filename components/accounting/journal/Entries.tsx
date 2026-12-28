"use client";
import { usePaginatedQuery, useQuery, type UsePaginatedQueryReturnType } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import {
  JournalEntryDescription,
  journalSourceLabel,
  journalStatusLabel,
  localizedAccountName,
} from "../journalEntryDisplay";
import type { ReversibleJournalEntry } from "../ManualJournalReversalAction";
import { Fact } from "./bits";
import { ByDay, ListEnd, NothingHere } from "./ByDay";
import { EntryLines } from "./EntryLines";
import { Reading } from "./Reading";
import { PeriodName } from "./period";

/** Empty means all of them. */
export type EntryFilter = Readonly<{ periodId: Id<"accountingPeriods"> | ""; accountId: Id<"chartOfAccounts"> | "" }>;

type Row = UsePaginatedQueryReturnType<typeof api.accountingLedger.listJournalEntries>["results"][number];
type Reversal = Readonly<{
  onAsk: (entry: ReversibleJournalEntry) => void;
  /** An opened entry reports what the server last said about it. */
  onSeen: (entry: ReversibleJournalEntry) => void;
}>;

/** The journal entries of a period and an account, the newest day first. */
export function Entries({ orgId, filter, onFilter, ...reversal }: Readonly<{
  orgId: Id<"organizations">;
  filter: EntryFilter;
  onFilter: (filter: EntryFilter) => void;
}> & Reversal) {
  const { t } = useLanguage();
  return (
    <>
      <LoadBoundary failed={t("JourFiltersUnread")}>
        <Filters orgId={orgId} filter={filter} onFilter={onFilter} />
      </LoadBoundary>
      <LoadBoundary key={`${filter.periodId}/${filter.accountId}`} failed={t("JourEntriesUnread")}>
        <EntryList orgId={orgId} filter={filter} {...reversal} />
      </LoadBoundary>
    </>
  );
}

const ALL = "ALL";
const chooser = "h-auto min-h-11 rounded-xl bg-(--show-page) px-3.5 text-start text-base font-medium shadow-none";

function Filters({ orgId, filter, onFilter }: Readonly<{
  orgId: Id<"organizations">;
  filter: EntryFilter;
  onFilter: (filter: EntryFilter) => void;
}>) {
  const { t, locale } = useLanguage();
  const periods = useQuery(api.accountingPeriods.list, { orgId });
  const accounts = useQuery(api.chartOfAccounts.list, { orgId });
  return (
    <div className="grid gap-3 @min-[560px]:grid-cols-2 @min-[900px]:max-w-3xl">
      <Select
        value={filter.periodId || ALL}
        onValueChange={(id) => onFilter({ ...filter, periodId: id === ALL ? "" : (id as Id<"accountingPeriods">) })}
      >
        <SelectTrigger aria-label={t("JourPeriod")} disabled={!periods} className={chooser} data-testid="gl-period-filter">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-72">
          <SelectItem value={ALL}>{t("AllPeriods")}</SelectItem>
          {[...(periods ?? [])]
            .sort((a, b) => b.startDate - a.startDate)
            .map((period) => (
              <SelectItem key={period._id} value={period._id}>
                <PeriodName period={period} locale={locale} />
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
      <Select
        value={filter.accountId || ALL}
        onValueChange={(id) => onFilter({ ...filter, accountId: id === ALL ? "" : (id as Id<"chartOfAccounts">) })}
      >
        <SelectTrigger aria-label={t("JourAccount")} disabled={!accounts} className={chooser} data-testid="gl-account-filter">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-72">
          <SelectItem value={ALL}>{t("AllAccounts")}</SelectItem>
          {[...(accounts ?? [])]
            .sort((a, b) => a.code.localeCompare(b.code))
            .map((account) => (
              <SelectItem key={account._id} value={account._id}>
                <bdi dir="auto">{localizedAccountName(account, locale)}</bdi>{" "}
                <bdi dir="ltr" className="text-muted-foreground">{account.code}</bdi>
              </SelectItem>
            ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function EntryList({ orgId, filter, ...reversal }: Readonly<{ orgId: Id<"organizations">; filter: EntryFilter }> & Reversal) {
  const { t } = useLanguage();
  const { results, status, loadMore } = usePaginatedQuery(
    api.accountingLedger.listJournalEntries,
    { orgId, periodId: filter.periodId || undefined, accountId: filter.accountId || undefined },
    { initialNumItems: 50 },
  );
  if (status === "LoadingFirstPage") return <Reading label={t("Loading")} />;
  if (status === "Exhausted" && results.length === 0) {
    const narrowed = Boolean(filter.periodId || filter.accountId);
    return <NothingHere title={t("JourNoEntries")}>{t(narrowed ? "JourNoneFiltered" : "JourNoneYet")}</NothingHere>;
  }
  return (
    <div className="space-y-6">
      <ByDay rows={results} at={(entry) => entry.accountingDate}>
        {(entry) => <Entry key={entry._id} orgId={orgId} entry={entry} {...reversal} />}
      </ByDay>
      <ListEnd status={status} found={results.length > 0} onMore={() => loadMore(50)} testIds={["gl-load-more-btn", "gl-all-loaded"]} />
    </div>
  );
}

/** One entry: what happened, and once opened what it did to each account. */
function Entry({ orgId, entry, ...reversal }: Readonly<{ orgId: Id<"organizations">; entry: Row }> & Reversal) {
  const { t, locale } = useLanguage();
  return (
    <div data-testid="journal-entry-row" data-entry-id={entry._id} data-memo={entry.memo}>
      <ClosedRow
        line={
          <span className="grid min-w-0 flex-1 gap-x-5 [overflow-wrap:anywhere] @min-[640px]:grid-cols-[minmax(0,1fr)_auto]">
            <span className="min-w-0" data-testid="journal-entry-memo">
              <JournalEntryDescription t={t} entry={entry} locale={locale} />
            </span>
            <span className="text-[0.9375rem] text-muted-foreground @min-[640px]:text-end">
              <span data-testid="journal-entry-number"><bdi dir="ltr">{entry.journalNumber}</bdi></span>
              {entry.status !== "POSTED" && (
                <strong className="ms-3 font-bold text-foreground @min-[640px]:ms-0 @min-[640px]:block">
                  {journalStatusLabel(t, entry.status)}
                </strong>
              )}
            </span>
          </span>
        }
      >
        <dl className="flex flex-wrap gap-x-10 gap-y-2">
          <Fact name={t("JourSource")} testId="journal-entry-source">{journalSourceLabel(t, entry)}</Fact>
          <Fact name={t("JourStatus")} testId="journal-entry-status">{journalStatusLabel(t, entry.status)}</Fact>
        </dl>
        <LoadBoundary failed={t("JourEntryUnread")}>
          <EntryLines orgId={orgId} entryId={entry._id} {...reversal} />
        </LoadBoundary>
      </ClosedRow>
    </div>
  );
}
