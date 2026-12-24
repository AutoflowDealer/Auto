"use client";

import { CostAccessNote } from "./CostAccessNote";
import { useState } from "react";
import { usePaginatedQuery, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useOrg } from "@/components/providers/OrgProvider";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { usePermissions } from "@/hooks/use-permissions";
import { PERMISSIONS } from "@/convex/utils/permissions";
import { useCurrencyFormatter } from "@/hooks/useCurrencyFormatter";
import { scaleForCurrency } from "./AccountingTabShared";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { dateInputToUtcMs, dateInputEndToUtcMs, todayDateInput, daysFromTodayDateInput } from "@/lib/dateInput";
import {
  JournalEntryDescription,
  journalDescriptionText,
  journalSourceLabel,
  journalStatusLabel,
  localizedAccountName,
} from "./journalEntryDisplay";
// SCRUM-1013: the "view lines" dialog lives in its own file.
import { JournalEntryLinesDialog } from "./JournalEntryLinesDialog";
import { reportDatesProblem } from "@/lib/reportRange";
import { ReportDatesAlert } from "./ReportDatesAlert";
import {
  enrichedDescription,
  isArabicLedgerDescription,
  legacyArabicDescription,
  translatedKey,
  type LedgerTransaction,
} from "./transactionRegisterText";

export function GeneralLedgerTab() {
  const { activeOrgId } = useOrg();
  const { t, locale } = useLanguage();
  const formatCurrency = useCurrencyFormatter();
  // SCRUM-902: journal entries carry acquisition cost, so the readers need view:cost_price as well as view:finance.
  const { hasAllPermissions, isOwner, isLoading: permissionsLoading } = usePermissions();
  const canReadJournal = isOwner || hasAllPermissions([PERMISSIONS.VIEW_FINANCE, PERMISSIONS.VIEW_COST_PRICE]);
  const journalEnabled = canReadJournal && !permissionsLoading;

  const [activeLedgerView, setActiveLedgerView] = useState<"gl" | "register">("gl");
  const [selectedEntryId, setSelectedEntryId] = useState<Id<"journalEntries"> | null>(null);

  const [startDateStr, setStartDateStr] = useState(() => daysFromTodayDateInput(-30));
  const [endDateStr, setEndDateStr] = useState(() => todayDateInput());
  const [filterActive, setFilterActive] = useState(false);

  // UTC boundaries, matching how transactions are dated — see lib/dateInput.ts.
  const startDate = filterActive ? dateInputToUtcMs(startDateStr) : undefined;
  const endDate = filterActive ? dateInputEndToUtcMs(endDateStr) : undefined;
  // SCRUM-1210: the server ignores a range with a missing date, so a broken filter must not be sent at all.
  const rangeProblem = startDate !== undefined && endDate !== undefined ? reportDatesProblem(startDate, endDate) : null;

  // AF-318-01 — accounting-period and account filters for the General
  // Ledger, both narrowing the SAME server-side indexed query
  // (accountingLedger.listJournalEntries) rather than fetching everything and
  // filtering in the browser.
  const [glPeriodId, setGlPeriodId] = useState<Id<"accountingPeriods"> | "ALL">("ALL");
  const [glAccountId, setGlAccountId] = useState<Id<"chartOfAccounts"> | "ALL">("ALL");

  const periods = useQuery(
    api.accountingPeriods.list,
    activeOrgId && activeLedgerView === "gl" ? { orgId: activeOrgId } : "skip"
  );
  const sortedPeriods = [...(periods ?? [])].sort((a, b) => b.startDate - a.startDate);

  const accounts = useQuery(
    api.chartOfAccounts.list,
    activeOrgId && activeLedgerView === "gl" ? { orgId: activeOrgId } : "skip"
  );
  const accountsById = new Map((accounts ?? []).map((a) => [a._id as string, a]));
  const sortedAccounts = [...(accounts ?? [])].sort((a, b) => a.code.localeCompare(b.code));

  // AF-318-01 — real cursor pagination (`usePaginatedQuery`), not a fixed
  // `limit: 100` that silently made every entry past the 100th unreachable.
  // The first page stays bounded; "Load more" below reaches the rest.
  const {
    results: journalEntries,
    status: journalStatus,
    loadMore: loadMoreJournalEntries,
  } = usePaginatedQuery(
    api.accountingLedger.listJournalEntries,
    activeOrgId && activeLedgerView === "gl" && journalEnabled
      ? {
          orgId: activeOrgId,
          ...(glPeriodId !== "ALL" ? { periodId: glPeriodId } : {}),
          ...(glAccountId !== "ALL" ? { accountId: glAccountId } : {}),
        }
      : "skip",
    { initialNumItems: 50 }
  );

  const entryDetails = useQuery(
    api.accountingLedger.getJournalEntry,
    activeOrgId && selectedEntryId && journalEnabled ? { orgId: activeOrgId, journalEntryId: selectedEntryId } : "skip"
  );

  const { results: transactions, status, loadMore } = usePaginatedQuery(
    api.transactions.list,
    activeOrgId && activeLedgerView === "register" && !rangeProblem
      ? { orgId: activeOrgId, startDate, endDate }
      : "skip",
    { initialNumItems: 100 }
  );

  const totalIn = transactions?.filter((t) => t.type === "IN").reduce((s, t) => s + t.amount, 0) ?? 0;
  const totalOut = transactions?.filter((t) => t.type === "OUT").reduce((s, t) => s + t.amount, 0) ?? 0;
  const localeCode = locale === "ar" ? "ar-JO" : "en-US";

  function transactionTypeLabel(type: "IN" | "OUT"): string {
    return type === "IN" ? t("TxIn") : t("TxOut");
  }

  function transactionCategoryLabel(category: string): string {
    const fallback = category.replace(/_/g, " ");
    return translatedKey(t, `TransactionCategory_${category}`, fallback);
  }

  function transactionDescription(transaction: LedgerTransaction): string {
    const structuredDescription = enrichedDescription(transaction, locale);
    if (structuredDescription) return structuredDescription;
    if (locale !== "ar") return transaction.description;
    if (isArabicLedgerDescription(transaction.description)) return transaction.description;
    return legacyArabicDescription(transaction) ??
      transaction.description;
  }

  const journalWithheld = activeLedgerView === "gl" && !permissionsLoading && !canReadJournal;
  const journalVisible = activeLedgerView === "gl" && !journalWithheld;

  return (
    <div className="p-6 space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-foreground">
            {activeLedgerView === "gl" ? t("GeneralLedger" as any) : t("TransactionRegister" as any)}
          </h2>
          <p className="text-sm text-muted-foreground">
            {activeLedgerView === "gl" ? t("JournalEntries" as any) : t("TransactionRegisterDesc" as any)}
          </p>
        </div>
        <div className="flex items-center rounded-lg border bg-muted/30 p-1 self-start sm:self-auto">
          <Button
            size="sm"
            variant={activeLedgerView === "gl" ? "secondary" : "ghost"}
            className="h-7 text-xs"
            onClick={() => setActiveLedgerView("gl")}
          >
            {t("GeneralLedger" as any)}
          </Button>
          <Button
            size="sm"
            variant={activeLedgerView === "register" ? "secondary" : "ghost"}
            className="h-7 text-xs"
            onClick={() => setActiveLedgerView("register")}
          >
            {t("TransactionRegister" as any)}
          </Button>
        </div>
      </div>

      {journalWithheld && (
        <CostAccessNote>
          {t("LedgerCostAccessRequired" as any)}
        </CostAccessNote>
      )}
      {journalVisible && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">{t("FilterByPeriod" as any)}</label>
              <Select
                value={glPeriodId === "ALL" ? "ALL" : String(glPeriodId)}
                onValueChange={(v) => setGlPeriodId(v === "ALL" ? "ALL" : (v as Id<"accountingPeriods">))}
              >
                <SelectTrigger className="h-8 w-56 text-sm" data-testid="gl-period-filter">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  <SelectItem value="ALL">{t("AllPeriods" as any)}</SelectItem>
                  {sortedPeriods.map((p) => (
                    <SelectItem key={p._id} value={p._id}>
                      <bdi dir="ltr">{p.fiscalYear}-P{p.periodNumber}</bdi>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">{t("FilterByAccount" as any)}</label>
              <Select
                value={glAccountId === "ALL" ? "ALL" : String(glAccountId)}
                onValueChange={(v) => setGlAccountId(v === "ALL" ? "ALL" : (v as Id<"chartOfAccounts">))}
              >
                <SelectTrigger className="h-8 w-64 text-sm" data-testid="gl-account-filter">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  <SelectItem value="ALL">{t("AllAccounts" as any)}</SelectItem>
                  {sortedAccounts.map((a) => (
                    <SelectItem key={a._id} value={a._id}>
                      <bdi dir="ltr" className="font-mono">{a.code}</bdi> — <bdi dir="auto">{localizedAccountName(a, locale)}</bdi>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="rounded-md border border-border overflow-x-auto">
            <Table>
              <TableHeader className="bg-muted/50">
                <TableRow>
                  <TableHead>{t("Date" as any)}</TableHead>
                  <TableHead>{t("EntryNumber" as any)}</TableHead>
                  <TableHead>{t("Memo" as any)}</TableHead>
                  <TableHead>{t("Source" as any)}</TableHead>
                  <TableHead>{t("Status" as any)}</TableHead>
                  <TableHead className="text-right">{t("Actions" as any)}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {journalStatus === "LoadingFirstPage" ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                      {t("Loading" as any)}
                    </TableCell>
                  </TableRow>
                ) : journalEntries.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center text-muted-foreground py-8">
                      {t("NoJournalEntriesFound" as any)}
                    </TableCell>
                  </TableRow>
                ) : (
                  journalEntries.map((entry) => (
                    <TableRow key={entry._id} data-testid="journal-entry-row" data-entry-id={entry._id} data-memo={entry.memo}>
                      <TableCell className="font-medium whitespace-nowrap" data-testid="journal-entry-date">
                        <bdi>{new Date(entry.accountingDate).toLocaleDateString(localeCode)}</bdi>
                      </TableCell>
                      <TableCell className="font-mono text-xs font-semibold whitespace-nowrap" data-testid="journal-entry-number">
                        <bdi dir="ltr">{entry.journalNumber}</bdi>
                      </TableCell>
                      {/* SCRUM-1013: built from structured facts; each line truncates at its end, full text in the title. */}
                      <TableCell
                        className="whitespace-normal"
                        title={journalDescriptionText(t, entry, locale)}
                        data-testid="journal-entry-memo"
                      >
                        <JournalEntryDescription t={t} entry={entry} locale={locale} />
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap" data-testid="journal-entry-source">
                        {journalSourceLabel(t, entry)}
                      </TableCell>
                      <TableCell>
                        <Badge variant="outline" data-testid="journal-entry-status">{journalStatusLabel(t, entry.status)}</Badge>
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          data-testid="view-entry-lines-btn"
                          onClick={() => setSelectedEntryId(entry._id)}
                        >
                          {t("ViewLines" as any)}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          {journalStatus === "CanLoadMore" && (
            <div className="flex justify-center">
              <Button
                variant="outline"
                size="sm"
                data-testid="gl-load-more-btn"
                onClick={() => loadMoreJournalEntries(50)}
              >
                {t("LoadMoreEntries" as any)}
              </Button>
            </div>
          )}
          {journalStatus === "LoadingMore" && (
            <div className="flex justify-center text-xs text-muted-foreground py-1">{t("Loading" as any)}</div>
          )}
          {journalStatus === "Exhausted" && journalEntries.length > 0 && (
            <p className="text-center text-xs text-muted-foreground" data-testid="gl-all-loaded">
              {t("AllJournalEntriesLoaded" as any)}
            </p>
          )}
        </>
      )}
      {activeLedgerView !== "gl" && (
        <>
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">{t("StartDate" as any)}</label>
              <Input type="date" value={startDateStr} onChange={(e) => setStartDateStr(e.target.value)} className="h-8 text-sm" />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-muted-foreground">{t("EndDate" as any)}</label>
              <Input type="date" value={endDateStr} onChange={(e) => setEndDateStr(e.target.value)} className="h-8 text-sm" />
            </div>
            <Button size="sm" variant={filterActive ? "default" : "outline"} onClick={() => setFilterActive(!filterActive)}>
              {filterActive ? t("ClearFilter" as any) : t("ApplyFilter" as any)}
            </Button>
          </div>
          <ReportDatesAlert problem={rangeProblem} />

          {!permissionsLoading && !canReadJournal ? (
            <CostAccessNote>
              {t("RegisterCostRowsWithheld" as any)}
            </CostAccessNote>
          ) : null}

          {!rangeProblem && (
            <>
              <div className="flex gap-4 text-sm">
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">{t("TxIn" as any)}: {formatCurrency(totalIn)}</span>
                <span className="font-semibold text-rose-600 dark:text-rose-400">{t("TxOut" as any)}: {formatCurrency(totalOut)}</span>
                <span className="text-muted-foreground font-semibold">{t("TxNet" as any)}: {formatCurrency(totalIn - totalOut)}</span>
              </div>

              <div className="rounded-md border border-border overflow-x-auto">
                <Table>
                  <TableHeader className="bg-muted/50">
                    <TableRow>
                      <TableHead>{t("Date" as any)}</TableHead>
                      <TableHead>{t("TypeLabel" as any)}</TableHead>
                      <TableHead>{t("Category" as any)}</TableHead>
                      <TableHead>{t("DescriptionLabel" as any)}</TableHead>
                      <TableHead className="text-right">{t("Amount" as any)}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {!transactions ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center text-muted-foreground py-8">{t("Loading" as any)}</TableCell>
                      </TableRow>
                    ) : transactions.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center text-muted-foreground py-8">{t("NoTransactionsFound" as any)}</TableCell>
                      </TableRow>
                    ) : (
                      transactions.map((tx) => {
                        const description = transactionDescription(tx);
                        return (
                          <TableRow key={tx._id}>
                            <TableCell className="font-medium">{new Date(tx.date).toLocaleDateString(localeCode)}</TableCell>
                            <TableCell>
                              <Badge
                                variant={tx.type === "IN" ? "default" : "destructive"}
                                className={tx.type === "IN" ? "bg-green-100 text-green-800 hover:bg-green-100 dark:bg-green-950/50 dark:text-green-200 dark:hover:bg-green-950/50" : ""}
                              >
                                {transactionTypeLabel(tx.type)}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              <Badge variant="outline" className="bg-muted/50 text-muted-foreground">
                                {transactionCategoryLabel(tx.category)}
                              </Badge>
                            </TableCell>
                            <TableCell className="max-w-[300px] truncate" title={description}>
                              {description}
                            </TableCell>
                            <TableCell className={`text-right font-semibold ${tx.type === "IN" ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>
                              {tx.type === "IN" ? "+" : "-"}{formatCurrency(tx.amount)}
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>

              {status === "CanLoadMore" && (
                <div className="flex justify-center">
                  <Button variant="outline" size="sm" onClick={() => loadMore(100)}>{t("LoadMore" as any)}</Button>
                </div>
              )}
            </>
          )}
        </>
      )}

      <JournalEntryLinesDialog
        open={!!selectedEntryId}
        onClose={() => setSelectedEntryId(null)}
        entryDetails={entryDetails}
        accountsById={accountsById}
      />
    </div>
  );
}
