"use client";
import { useEffect } from "react";
import { useQuery } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { supportedCurrencyScale } from "../AccountingTabShared";
import {
  JournalLineDescription,
  localizedAccountName,
  unshownMemo,
  type JournalTranslate,
  type LedgerAccountLike,
} from "../journalEntryDisplay";
import { ManualJournalReversalAction, type ReversibleJournalEntry } from "../ManualJournalReversalAction";
import { formatMinorExact } from "../manualJournalAmount";
import { Fact, figures } from "./bits";
import { LineOfTable, LinesTable, NoAmount } from "./LinesTable";
import { PeriodName } from "./period";
import { Reading } from "./Reading";

const lineTestIds = { row: "journal-line-row", debit: "line-debit", credit: "line-credit" };

/**
 * The inside of an opened entry: what it did to each account, as the server holds it. Nothing is added up here,
 * because the server sends no total to show.
 */
export function EntryLines({ orgId, entryId, onAsk, onSeen }: Readonly<{
  orgId: Id<"organizations">;
  entryId: Id<"journalEntries">;
  onAsk: (entry: ReversibleJournalEntry) => void;
  onSeen: (entry: ReversibleJournalEntry) => void;
}>) {
  const { t, locale } = useLanguage();
  const read = useQuery(api.accountingLedger.getJournalEntry, { orgId, journalEntryId: entryId });
  const accounts = useQuery(api.chartOfAccounts.list, { orgId });
  const entry = read?.entry;
  useEffect(() => {
    if (entry) onSeen(entry);
  }, [entry, onSeen]);

  if (read === undefined || accounts === undefined) return <Reading label={t("Loading")} />;
  if (read === null) return <p className="font-bold">{t("JourEntryGone")}</p>;

  const byId = new Map<string, LedgerAccountLike>(accounts.map((account) => [account._id, account]));
  const recorded = unshownMemo(t, { ...read.entry, display: read.display }, locale);
  return (
    <div className="space-y-4">
      <LinesTable>
        {read.lines.map((line) => {
          const currency = line.currency || read.entry.currency;
          const scale = line.scale ?? supportedCurrencyScale(currency);
          const amount = (minor: number) => <Amount minor={minor} currency={currency} scale={scale} t={t} locale={locale} />;
          return (
            <LineOfTable
              key={line._id}
              testIds={lineTestIds}
              account={
                <>
                  <span data-testid="line-account">
                    <Account account={byId.get(line.accountId)} id={line.accountId} locale={locale} />
                    {line.display?.bankName && (
                      <span data-testid="line-bank" className="block text-[0.9375rem]">
                        {t("JournalLineBank")}: <bdi>{line.display.bankName}</bdi>
                      </span>
                    )}
                  </span>
                  <span data-testid="line-description" className="block text-[0.9375rem] text-muted-foreground">
                    <JournalLineDescription t={t} line={line} />
                  </span>
                </>
              }
              debit={amount(line.debitMinor)}
              credit={amount(line.creditMinor)}
            />
          );
        })}
      </LinesTable>
      {(read.period || recorded) && (
        <dl className="flex flex-wrap gap-x-10 gap-y-2">
          {read.period && <Fact name={t("JournalPeriod")} testId="entry-period"><PeriodName period={read.period} locale={locale} /></Fact>}
          {recorded && <Fact name={t("JournalRecordedText")} testId="entry-memo"><bdi dir="auto">{recorded}</bdi></Fact>}
        </dl>
      )}
      <ManualJournalReversalAction entry={read.entry} onAsk={onAsk} />
    </div>
  );
}

function Account({ account, id, locale }: Readonly<{ account: LedgerAccountLike | undefined; id: string; locale: string }>) {
  if (!account) return <bdi dir="ltr">{id}</bdi>;
  return (
    <span>
      <bdi dir="auto">{localizedAccountName(account, locale)}</bdi>{" "}
      <bdi dir="ltr" className="text-muted-foreground">{account.code}</bdi>
    </span>
  );
}

/** One side of a line, exact to the last digit. The other side is a dash. */
function Amount({ minor, currency, scale, t, locale }: Readonly<{
  minor: number;
  currency: string | undefined;
  scale: number | null;
  t: JournalTranslate;
  locale: "en" | "ar";
}>) {
  if (minor <= 0) return <NoAmount />;
  if (currency && scale !== null) return <bdi>{formatMinorExact(minor, scale, currency, figures(locale))}</bdi>;
  return <span className="text-(--show-accent-text)">{t("JourUnknownScale")} <bdi>{minor}</bdi></span>;
}
