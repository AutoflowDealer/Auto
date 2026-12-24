import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { formatLocalized } from "@/lib/dateLocale";
import type { Locale } from "@/lib/i18n/dictionaries";
import {
  DealClosingReadinessList,
  type ClosingReadinessView,
} from "./DealClosingReadinessList";
import { groupHeading, Row, rowButton, rowList, sectionNote } from "./SectionRows";

/** The same labels the legal-invoice dialog offers, so the record reads as it was entered. */
const LEGAL_INVOICE_ISSUED_TO_LABEL: Record<string, string> = {
  FINANCE_COMPANY: "PartyFinancier",
  CUSTOMER: "Customer",
  OTHER: "Other",
};

export type DealClosingChecklist = {
  readiness: ClosingReadinessView | undefined;
  serviceUnavailable?: boolean;
  legalInvoice?: {
    recorded?: {
      amountMinor: number;
      number?: string;
      date?: number;
      issuedTo?: string;
    };
    /** Absent once the server freezes the deal's economics (SCRUM-691 F-PNTR-5). */
    onRecord?: () => void;
  };
};

export function DealClosingReadinessPanel({
  closingChecklist,
  destinations,
  noCostCloseout,
  money,
  locale,
  t,
}: Readonly<{
  closingChecklist: DealClosingChecklist;
  destinations: ComponentProps<typeof DealClosingReadinessList>["destinations"];
  noCostCloseout?: ReactNode;
  money: (minor: number) => string;
  locale: Locale;
  t: (key: string) => string;
}>) {
  const recordedInvoice = closingChecklist.legalInvoice?.recorded;
  return (
    <div className="space-y-4" data-testid="deal-closing-checklist">
      <h4 className={groupHeading}>{t("ClosingReadinessHeading")}</h4>
      <DealClosingReadinessList
        readiness={closingChecklist.readiness}
        serviceUnavailable={closingChecklist.serviceUnavailable}
        destinations={destinations}
        t={t}
      />
      {noCostCloseout}
      {closingChecklist.legalInvoice &&
        (recordedInvoice ? (
          <dl className={rowList} data-testid="deal-legal-invoice">
            <Row label={t("LegalInvoiceAmount")}>
              <bdi className="tabular-nums">{money(recordedInvoice.amountMinor)}</bdi>
            </Row>
            <Row label={t("LegalInvoiceNumber")}>
              <bdi>{recordedInvoice.number ?? "-"}</bdi>
            </Row>
            <Row label={t("LegalInvoiceDate")}>
              {recordedInvoice.date
                ? formatLocalized(recordedInvoice.date, "d MMM yyyy", locale)
                : "-"}
            </Row>
            <Row label={t("LegalInvoiceIssuedTo")}>
              {recordedInvoice.issuedTo
                ? t(LEGAL_INVOICE_ISSUED_TO_LABEL[recordedInvoice.issuedTo] ?? "Other")
                : "-"}
            </Row>
          </dl>
        ) : (
          <p className={sectionNote}>{t("LegalInvoiceNotRecorded")}</p>
        ))}
      {closingChecklist.legalInvoice?.onRecord && (
        <Button
          type="button"
          variant="outline"
          className={rowButton}
          onClick={closingChecklist.legalInvoice.onRecord}
        >
          {t("RecordLegalInvoice")}
        </Button>
      )}
    </div>
  );
}
