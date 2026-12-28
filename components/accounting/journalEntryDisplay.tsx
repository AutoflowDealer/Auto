"use client";

/**
 * SCRUM-1013 — how a General Ledger journal entry reads on screen.
 *
 * Every label comes from the structured display facts `accountingLedger`
 * returns (convex/accounting/journalDisplay.ts) through the EN/AR dictionaries,
 * never from the raw `sourceType: sourceId` key. Text that a person typed, bank
 * names, entry numbers and any stored English sentence are wrapped in `<bdi>` so
 * they keep their own direction inside Arabic, right-to-left prose — the same
 * isolation BankTransfersPanel and ChartOfAccountsManagement already use.
 */
import type { ReactNode } from "react";
import type { JournalEntryDisplay, JournalLineDisplay, TransferEndpoint } from "@/convex/accounting/journalDisplay";
import { interpolate } from "@/lib/i18n/interpolate";

export type JournalTranslate = (key: string) => string;

/** `t` returns the key itself when a dynamic key is missing; fall back instead of showing it. */
function labelOrNull(t: JournalTranslate, key: string): string | null {
  const value = t(key);
  return value && value !== key ? value : null;
}

export interface JournalEntryLike {
  memo?: string | null;
  status?: string | null;
  category?: string | null;
  display?: JournalEntryDisplay | null;
}

export function journalStatusLabel(t: JournalTranslate, status: string | null | undefined): string {
  if (!status) return "—";
  return labelOrNull(t, `JournalStatus_${status}`) ?? status;
}

/** The family label for the Source column. Unknown or missing facts read as a neutral "system entry". */
export function journalSourceLabel(t: JournalTranslate, entry: JournalEntryLike): string {
  const family = entry.display?.sourceFamily ?? (entry.category === "MANUAL" ? "MANUAL_JOURNAL" : "OTHER");
  return labelOrNull(t, `JournalSource_${family}`) ?? labelOrNull(t, "JournalSource_OTHER") ?? "—";
}

/** The localized headline of an entry, or null when only the stored sentence is known. */
export function journalHeadline(t: JournalTranslate, entry: JournalEntryLike): string | null {
  const display = entry.display;
  const family = display?.sourceFamily;
  const eventLabel = display?.eventType
    ? labelOrNull(t, `JournalEvent_${display.eventType}`)
    : family === "MANUAL_JOURNAL" || family === "OPENING_BALANCE"
      ? labelOrNull(t, `JournalSource_${family}`)
      : null;
  if (display?.isReversal) {
    return eventLabel ? interpolate(t("JournalReversalOf"), { event: eventLabel }) : labelOrNull(t, "JournalReversalEntry");
  }
  return eventLabel;
}

function endpointLabel(t: JournalTranslate, endpoint: TransferEndpoint): string {
  if (endpoint.kind === "CASH") return t("DashboardCashOnHand");
  return endpoint.bankName || t("JournalUnnamedBank");
}

/**
 * The stored memo, when it still says something the built text does not.
 *
 * Without a headline the stored sentence is all there is, so it is shown
 * unchanged (never translated by guess). With one, the English memo is kept as a
 * secondary line in English only, where it can carry a party name the headline
 * does not; in Arabic it is the recorded text inside the opened entry.
 */
function secondaryStoredMemo(entry: JournalEntryLike, headline: string | null, locale: string): string | null {
  const memo = entry.memo?.trim() || null;
  if (!memo) return null;
  if (!headline) return memo;
  if (entry.display?.note) return null;
  if (locale === "ar") return null;
  return memo.toLowerCase() === headline.toLowerCase() ? null : memo;
}

/** The stored memo, unless <JournalEntryDescription> already shows it: the recorded text of an opened entry. */
export function unshownMemo(t: JournalTranslate, entry: JournalEntryLike, locale: string): string | null {
  const memo = entry.memo?.trim() || null;
  if (!memo || memo === entry.display?.note?.trim()) return null;
  return secondaryStoredMemo(entry, journalHeadline(t, entry), locale) ? null : memo;
}

/**
 * What happened, for the line of one journal entry: the words that say most are first and bold. Nothing is cut.
 * It is made of spans, because it stands inside a <summary>.
 */
export function JournalEntryDescription({ t, entry, locale }: Readonly<{
  t: JournalTranslate; entry: JournalEntryLike; locale: string;
}>): ReactNode {
  const display = entry.display;
  const headline = journalHeadline(t, entry);
  const transfer = display?.transfer;
  const stored = secondaryStoredMemo(entry, headline, locale);
  const bold = "block text-[1.0625rem] font-extrabold";
  const quiet = "block text-[0.9375rem] text-muted-foreground";
  // "Manual journal" says less than what the person who wrote it called it.
  if (headline && display?.note && display.sourceFamily === "MANUAL_JOURNAL" && !display.isReversal) {
    return (
      <>
        <span className={bold} data-testid="journal-entry-note"><bdi dir="auto">{display.note}</bdi></span>
        <span className={quiet} data-testid="journal-entry-headline">{headline}</span>
        <EntryLinks t={t} display={display} className={quiet} />
      </>
    );
  }
  return (
    <>
      {headline && (
        <span className={bold} data-testid="journal-entry-headline">
          {headline}
          {transfer && (
            <>
              {": "}
              {t("BankTransferFrom")} <bdi>{endpointLabel(t, transfer.from)}</bdi>{" "}
              {t("BankTransferTo")} <bdi>{endpointLabel(t, transfer.to)}</bdi>
            </>
          )}
        </span>
      )}
      {display?.note && (
        <span className={quiet} data-testid="journal-entry-note">
          {t("JournalNote")}: <bdi dir="auto">{display.note}</bdi>
        </span>
      )}
      {stored && <span className={headline ? quiet : bold}><bdi dir="auto">{stored}</bdi></span>}
      {!headline && !stored && <span className={bold}>{journalSourceLabel(t, entry)}</span>}
      {display && <EntryLinks t={t} display={display} className={quiet} />}
    </>
  );
}

/** Which entry this one reverses, and which one reversed it. */
function EntryLinks({ t, display, className }: Readonly<{ t: JournalTranslate; display: JournalEntryDisplay; className: string }>) {
  return (
    <>
      {display.reversalOf && (
        <span className={className} data-testid="journal-entry-reverses">
          {t("JournalReversesEntry")} <bdi dir="ltr">{display.reversalOf.journalNumber}</bdi>
        </span>
      )}
      {display.reversedBy && (
        <span className={className} data-testid="journal-entry-reversed-by">
          {t("JournalReversedByEntry")} <bdi dir="ltr">{display.reversedBy.journalNumber}</bdi>
        </span>
      )}
    </>
  );
}

export interface LedgerAccountLike {
  code: string;
  name: string;
  nameAr?: string | null;
}

/** Chart-of-accounts name in the user's language; English when no Arabic name was entered. */
export function localizedAccountName(account: LedgerAccountLike, locale: string): string {
  return (locale === "ar" ? account.nameAr || account.name : account.name) || "—";
}

/** What one line of an opened entry says beside its account. Nothing when nothing was recorded. */
export function JournalLineDescription({ t, line }: {
  t: JournalTranslate;
  line: { description?: string | null; display?: JournalLineDisplay | null };
}): ReactNode {
  const display = line.display;
  const leg = display?.transferLeg === "IN" ? t("JournalTransferIn")
    : display?.transferLeg === "OUT" ? t("JournalTransferOut")
      : null;
  const text = display ? display.description : line.description?.trim() || null;
  return (
    <>
      {leg ?? (text && <bdi dir="auto">{text}</bdi>)}
      {display?.isReversalLine && <> ({t("JournalLineReversal")})</>}
    </>
  );
}
