"use client";

import type { ComponentProps } from "react";
import { CheckCircle2, FileDown, HandCoins } from "lucide-react";
import { DepositReceiptVouchers } from "@/components/deposits/DepositReceiptVouchers";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const actionLayout = "h-auto min-h-11 min-w-0 w-full whitespace-normal py-3 @min-[540px]:w-fit";
export const primaryAction = cn(mainButton, actionLayout);
export const secondaryAction = cn(outlineButton, actionLayout);

type Vouchers = ComponentProps<typeof DepositReceiptVouchers>;

export function QuoteTools({
  activeOrgId, receipts, orgBranding, truncated, canRecordDeposit, saleSubmitted,
  highlightDownload, onDownload, onDeposit,
}: Readonly<{
  activeOrgId?: Vouchers["orgId"] | null;
  receipts: Vouchers["receipts"];
  orgBranding: Vouchers["branding"];
  truncated?: boolean;
  canRecordDeposit: boolean;
  saleSubmitted: boolean;
  highlightDownload: boolean;
  onDownload: () => void;
  onDeposit: () => void;
}>) {
  const { t } = useLanguage();
  return (
    <section aria-labelledby="quote-tools" className="space-y-3">
      <h2 className="text-lg font-extrabold" id="quote-tools">{t("WizQuoteActions")}</h2>
      <div className="flex flex-wrap items-center gap-3 [&_button]:min-h-11 [&_select]:min-h-11 [&_button]:whitespace-normal [&_button]:h-auto [&_button]:py-2 [&>div]:min-w-0">
        <Button
          onClick={onDownload}
          variant="outline"
          className={highlightDownload ? primaryAction : secondaryAction}
          size="lg"
        >
          <FileDown className="w-4 h-4 me-2" />
          {t("DownloadPDFQuote")}
        </Button>

        <Button
          onClick={onDeposit}
          disabled={saleSubmitted}
          variant="outline"
          size="lg"
          className={secondaryAction}
        >
          <HandCoins className="w-4 h-4 me-2" />
          {canRecordDeposit
            ? t(receipts.length ? "RecordAdditionalDeposit" : "RecordDeposit")
            : t(receipts.length ? "RequestAdditionalDeposit" : "RequestDeposit")}
        </Button>

        {receipts.some(({ status }) => status === "HELD" || status === "APPLIED") && (
          <Button type="button" variant="outline" disabled size="lg" className={secondaryAction}>
            <CheckCircle2 className="size-4 me-2" aria-hidden />
            {t("DepositRecorded")}
          </Button>
        )}

        {activeOrgId && receipts.length > 0 && (
          <DepositReceiptVouchers
            orgId={activeOrgId}
            receipts={receipts}
            branding={orgBranding}
            truncated={truncated}
          />
        )}
      </div>
    </section>
  );
}
