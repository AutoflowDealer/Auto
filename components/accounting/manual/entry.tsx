/** What the cards and the windows of the manual entries say about an entry that waits. */
import type { ReactNode } from "react";
import type { FunctionReturnType } from "convex/server";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { skeletonBar } from "@/components/page-kit/styles";
import type { api } from "@/convex/_generated/api";
import { cn } from "@/lib/utils";
import { figures } from "../journal/bits";
import { LineOfTable, LinesTable, NoAmount } from "../journal/LinesTable";
import { localizedAccountName } from "../journalEntryDisplay";
import { formatMinorExact } from "../manualJournalAmount";
import { savedDraftCurrency } from "../manualJournalCurrency";
import type { useManualJournalLookups } from "../useManualJournalLookups";

export type Draft = FunctionReturnType<typeof api.financialAudit.listPendingManualJournals>[number];
export type Reversal = FunctionReturnType<typeof api.manualJournalReversal.listPendingManualJournalReversals>[number];
/** The names of the accounts and the banks. An entry may name one that was turned off since, so these are all of them. */
export type Names = Pick<ReturnType<typeof useManualJournalLookups>, "accounts" | "accountsLoading" | "banks">;

/** The server returns no more requests than this at once (convex/manualJournalReversal.ts, PENDING_RETURN_LIMIT). */
export const REVERSALS_AT_ONCE = 100;
/**
 * It finds them among this many of the newest requests, decided ones too (PENDING_SCAN_LIMIT there), and does not say
 * when there were more. So a short answer, or an empty one, is not proof that nothing older waits.
 */
export const REVERSALS_LOOKED_AT = 500;

/** Why nobody can approve this entry, or null. The server refuses both cases as well. */
export function cannotApprove(draft: Draft): "ManCannotNoDate" | "ManualJournalDraftCurrencyNotRecorded" | null {
  if (savedDraftCurrency(draft.currency) === null) return "ManualJournalDraftCurrencyNotRecorded";
  return draft.accountingDate === undefined ? "ManCannotNoDate" : null;
}

/** Everything a decision is about, to tell whether it is still what the person looked at. */
export const draftContent = (draft: Draft) =>
  JSON.stringify([draft.memo, draft.accountingDate, draft.currency, draft.lines]);
export const reversalContent = (request: Reversal) =>
  JSON.stringify([request.journalEntryId, request.reversalDate, request.reason]);

/**
 * The two sides of an entry, in the currency saved with it (SCRUM-1142) and that currency's own scale: never the
 * organization's, and never one worked out from today's accounts. Without a saved currency no amount is shown.
 */
export function DraftLines({ draft, names }: Readonly<{ draft: Draft; names: Names }>) {
  const { t, locale } = useLanguage();
  const saved = savedDraftCurrency(draft.currency);
  const amount = (minor: number): ReactNode => {
    if (minor <= 0) return <NoAmount />;
    return saved && <bdi dir="ltr">{formatMinorExact(minor, saved.scale, saved.currency, figures(locale))}</bdi>;
  };
  return (
    <LinesTable>
      {draft.lines.map((line, index) => {
        const account = names.accounts.find(({ _id }) => _id === line.accountId);
        const bank = line.bankAccountId && names.banks.find(({ _id }) => _id === line.bankAccountId);
        return (
          <LineOfTable
            // The lines of an entry that waits never change their order.
            key={index}
            account={
              <>
                {!account && names.accountsLoading ? (
                  <span role="status" className={cn(skeletonBar, "block h-4 w-32")}>
                    <span className="sr-only">{t("Loading")}</span>
                  </span>
                ) : (
                  <bdi dir="auto" className="font-semibold">
                    {account ? localizedAccountName(account, locale) : line.accountId}
                  </bdi>
                )}
                {bank && (
                  <span className="block text-[0.9375rem] text-muted-foreground">
                    {t("ManualJournalBankOnDraft")}: <bdi dir="auto">{bank.name}</bdi>
                  </span>
                )}
              </>
            }
            debit={amount(line.debitMinor)}
            credit={amount(line.creditMinor)}
          />
        );
      })}
    </LinesTable>
  );
}
