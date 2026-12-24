"use client";

import { useLanguage } from "@/components/providers/LanguageProvider";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";
import type { OrgBranding } from "@/components/print/DocumentLetterhead";
import { FILE_PAPER, Ltr, PaperFilled, PaperHead, PaperPairs, PaperSheet, PaperSigns, PaperTotal } from "@/components/print/Paper";
import { amountInWords } from "@/lib/amountInWords";

interface ReceiptVoucherPrintTemplateProps {
  voucherNumber: string;
  customerName: string;
  descriptionAr: string;
  amount: number;
  currency: string;
  issuedAtStr: string;
  /** What became of the money since: a paper for money that was given back must not read as money held. */
  mark?: "returned" | "cancelled";
  orgBranding?: OrgBranding;
}

/** Receipt voucher (سند قبض): proof of payment, made whenever a deposit is recorded. */
export function ReceiptVoucherPrintTemplate({
  voucherNumber,
  customerName,
  descriptionAr,
  amount,
  currency,
  issuedAtStr,
  mark,
  orgBranding,
}: ReceiptVoucherPrintTemplateProps) {
  const { t, isRtl } = useLanguage();
  const money = useMoneyDisplay();
  const words = amountInWords(amount, currency, isRtl ? "ar" : "en");

  return (
    <PaperSheet id="receipt-voucher-pdf-content" rtl={isRtl} className={FILE_PAPER}>
      <PaperHead
        branding={orgBranding}
        title={t("PaperReceiptTitle")}
        facts={[
          [t("PaperReceiptNumber"), <Ltr key="number">{voucherNumber}</Ltr>],
          [t("PaperDate"), <bdi key="date">{issuedAtStr}</bdi>],
        ]}
      />
      {mark && (
        <p className="mb-4 w-fit rounded-md border-2 border-[#1c1917] px-4 py-1 text-[19px] font-extrabold">
          {t(mark === "returned" ? "PaperReturned" : "PaperCancelled")}
        </p>
      )}
      <PaperPairs pairs={[[t("PaperReceivedFrom"), <bdi key="name">{customerName}</bdi>]]} />
      <PaperTotal label={t("PaperAmount")}><bdi>{money.format(amount, currency)}</bdi></PaperTotal>
      {words && (
        <p className="mb-4 mt-2 px-3 font-semibold">
          <PaperFilled text={t("PaperInWords")} place="words">{words}</PaperFilled>
        </p>
      )}
      <PaperPairs pairs={[[t("PaperFor"), <bdi key="for">{descriptionAr}</bdi>]]} />
      <PaperSigns
        places={[
          { key: "receiver", label: t("PaperReceiverSign") },
          { key: "dealer", label: t("PaperStamp") },
        ]}
      />
    </PaperSheet>
  );
}
