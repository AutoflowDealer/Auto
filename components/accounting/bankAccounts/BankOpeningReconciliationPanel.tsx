"use client";

import type { ReactNode } from "react";
import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { useLanguage } from "@/components/providers/LanguageProvider";

type OpeningReconciliation = FunctionReturnType<typeof api.bankAccounts.openingReconciliation>;

type Props = {
  reconciliation: OpeningReconciliation;
  /** Formats a minor-unit amount in the given currency. */
  formatMinor: (minor: number, currency: string) => string;
};

const HEADS = ["OpeningBankPosted", "OpeningBankStated", "OpeningBankDifference"] as const;

/** On a phone a bank is a small block, and each figure carries the name its column has on a wide screen. */
function Figure({ name, children }: Readonly<{ name: string; children: ReactNode }>) {
  return (
    <td
      role="cell"
      data-label={name}
      className="flex items-baseline justify-between gap-4 py-0.5 text-end font-semibold before:text-start before:text-[0.9375rem] before:font-medium before:text-muted-foreground before:content-[attr(data-label)] @min-[640px]:table-cell @min-[640px]:py-2.5 @min-[640px]:ps-4 @min-[640px]:before:hidden"
    >
      {children}
    </td>
  );
}

/**
 * SCRUM-858 S5 (owner ruling SCRUM-858#c23884): each bank's posted opening beside the balance the dealership
 * stated for it, with any difference shown under the owner's label. Display only: the report is read-only on the
 * server, so nothing here posts a journal or changes a balance.
 */
export function BankOpeningReconciliationPanel({ reconciliation, formatMinor }: Readonly<Props>) {
  const { t, isRtl } = useLanguage();
  if (reconciliation.status === "NO_OPENING") return null;

  if (reconciliation.status === "OPENING_PROOF_UNAVAILABLE") {
    return (
      <p role="status" className="font-bold text-(--show-amber-text)" data-testid="opening-bank-unavailable">
        {t("OpeningBankProofUnavailable")}
      </p>
    );
  }

  const difference = reconciliation.unexplainedOpeningDifference;
  const unattributed = reconciliation.unattributedOpeningMinor ?? 0;
  const openingCurrency = reconciliation.currency ?? "";
  return (
    <div className="space-y-4" data-testid="opening-bank-panel">
      {/* The roles are written out: a table that is laid out as blocks loses its own in some browsers. */}
      <table role="table" className="block w-full @min-[640px]:table">
        <caption className="sr-only">{t("OpeningBankPanelTitle")}</caption>
        <thead role="rowgroup" className="sr-only @min-[640px]:not-sr-only @min-[640px]:table-header-group">
          <tr role="row" className="text-[0.9375rem] text-muted-foreground">
            <th role="columnheader" scope="col" className="py-2 text-start font-medium">{t("BankLateOpeningBank")}</th>
            {HEADS.map((head) => (
              <th key={head} role="columnheader" scope="col" className="py-2 text-end font-medium @min-[640px]:ps-4">{t(head)}</th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup" className="block @min-[640px]:table-row-group">
          {(reconciliation.banks ?? []).map((bank) => (
            <tr
              key={bank.bankAccountId}
              role="row"
              className="block border-t py-3 @min-[640px]:table-row @min-[640px]:py-0"
              data-testid={`opening-bank-row-${bank.bankAccountId}`}
            >
              <td role="cell" className="block pb-1 font-extrabold @min-[640px]:table-cell @min-[640px]:py-2.5">
                <bdi>{bank.name}</bdi>
              </td>
              <Figure name={t("OpeningBankPosted")}>
                {bank.openingLineMinor === null ? "—" : formatMinor(bank.openingLineMinor, bank.currency)}
              </Figure>
              <Figure name={t("OpeningBankStated")}>{formatMinor(bank.referenceOpeningMinor, bank.currency)}</Figure>
              <Figure name={t("OpeningBankDifference")}>
                {bank.lateOpeningPosted ? t("BankLateOpeningPostedAfterCutover")
                  : bank.referenceAfterOpening ? t("BankStatementAfterOpening")
                  : bank.referenceNotComparable ? t("BankStatementNotComparable")
                  : bank.differenceMinor === null || bank.differenceMinor === 0 ? "—" : formatMinor(bank.differenceMinor, bank.currency)}
              </Figure>
            </tr>
          ))}
        </tbody>
      </table>
      {unattributed !== 0 && (
        <p className="font-semibold text-(--show-amber-text)" role="note" data-testid="opening-bank-unattributed">
          {t("OpeningBankUnattributed")}: {formatMinor(unattributed, openingCurrency)}
        </p>
      )}
      {difference && (
        <div className="rounded-[18px] bg-(--show-panel) px-[18px] py-4" role="note" data-testid="opening-bank-difference">
          <p className="font-bold">{isRtl ? difference.label.ar : difference.label.en}</p>
          <ul>
            {difference.currencies.map((entry) => (
              <li key={entry.currency}>
                {t("OpeningBankNet")}: {formatMinor(entry.differenceMinor, entry.currency)} · {t("OpeningBankAbsolute")}:{" "}
                {formatMinor(entry.absoluteDifferenceMinor, entry.currency)}
              </li>
            ))}
          </ul>
          <p className="text-[0.9375rem] text-muted-foreground">{t("OpeningBankReportOnly")}</p>
        </div>
      )}
    </div>
  );
}
