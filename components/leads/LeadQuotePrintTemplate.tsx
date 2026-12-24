"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import type { OrgBranding } from "@/components/print/DocumentLetterhead";
import { FILE_PAPER, Ltr, PaperHead, PaperPairs, PaperSheet, PaperTotal } from "@/components/print/Paper";

interface LeadQuotePrintTemplateProps {
  customerName: string;
  vehicleSummary: string;
  estimatedPrice: number;
  dateStr: string;
  orgBranding?: OrgBranding;
}

/** Quick, informal price estimate printed directly from a lead: no VIN or persisted quote row yet. */
export function LeadQuotePrintTemplate({
  customerName,
  vehicleSummary,
  estimatedPrice,
  dateStr,
  orgBranding,
}: LeadQuotePrintTemplateProps) {
  const { t, isRtl } = useLanguage();

  return (
    <PaperSheet id="lead-quote-pdf-content" rtl={isRtl} className={FILE_PAPER}>
      <PaperHead
        branding={orgBranding}
        title={t("PaperEstimateTitle")}
        facts={[[t("PaperDate"), <bdi key="date">{dateStr}</bdi>]]}
      />
      <PaperPairs
        pairs={[
          [t("PaperPreparedFor"), <bdi key="name">{customerName}</bdi>],
          [t("PaperVehicle"), <bdi key="car">{vehicleSummary}</bdi>],
        ]}
      />
      <PaperTotal label={t("PaperAsking")}>
        <Ltr>
          {estimatedPrice.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 20 })}{" "}
          {orgBranding?.currencySymbol ?? "JOD"}
        </Ltr>
      </PaperTotal>
      <p className="mt-4 text-[13px] text-[#57534e]">{t("PaperEstimateNote")}</p>
    </PaperSheet>
  );
}
