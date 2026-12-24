"use client";

import { useQuery } from "convex/react";
import { DepositReceiptVouchers } from "@/components/deposits/DepositReceiptVouchers";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { RecordDepositDialog } from "@/components/sales/wizard/components/RecordDepositDialog";
import { Button } from "@/components/ui/button";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { groupHeading, rowButton } from "./SectionRows";

export type DealQuoteDepositReceiptsProps = Readonly<{
  orgId: Id<"organizations">;
  quoteId: Id<"quotes">;
  receiptQuoteId?: Id<"quotes">;
  canRecord: boolean;
  hasPendingRequest: boolean;
}>;

/**
 * The deposit dialog's open quote is owned by the view (SCRUM-1018): this
 * section's button and the first-payment "paid at the showroom" choice open the
 * SAME dialog, so the two entry points cannot drift apart.
 */
export function DealQuoteDepositReceipts({
  orgId, quoteId, receiptQuoteId, canRecord, hasPendingRequest, dialogQuoteId, onDialogQuoteIdChange: setDialogQuoteId,
}: DealQuoteDepositReceiptsProps & Readonly<{
  dialogQuoteId: Id<"quotes"> | undefined;
  onDialogQuoteIdChange: (quoteId: Id<"quotes"> | undefined) => void;
}>) {
  const { t } = useLanguage();
  const history = useQuery(api.paymentVouchers.listQuoteReceipts, { orgId, quoteId });
  const deposits = history?.receipts ?? [];
  const brandingArgs = deposits.length ? { orgId } : "skip";
  const settings = useQuery(api.orgSettings.get, brandingArgs);
  const logoUrl = useQuery(api.orgSettings.getLogoUrl, brandingArgs);
  if (!receiptQuoteId && deposits.length === 0) return null;

  return (
    <section aria-label={t("DepositReceiptHistory")} className="space-y-3">
      <h4 className={groupHeading}>{t("DepositReceiptHistory")}</h4>
      {deposits.length > 0 && (
        <DepositReceiptVouchers
          orgId={orgId}
          receipts={deposits}
          truncated={history?.truncated}
          branding={{
            name: settings?.dealershipName,
            legalName: settings?.legalCompanyName,
            address: settings?.dealershipAddress,
            phone: settings?.dealershipPhone,
            logoUrl,
          }}
        />
      )}
      {receiptQuoteId && (
        <Button
          type="button"
          variant="outline"
          className={rowButton}
          disabled={hasPendingRequest}
          onClick={() => setDialogQuoteId(receiptQuoteId)}
        >
          {t(canRecord
            ? deposits.length ? "RecordAdditionalDeposit" : "RecordDeposit"
            : deposits.length ? "RequestAdditionalDeposit" : "RequestDeposit")}
        </Button>
      )}
      {receiptQuoteId && (
        <RecordDepositDialog
          key={receiptQuoteId}
          quoteId={receiptQuoteId}
          open={dialogQuoteId === receiptQuoteId}
          onOpenChange={(open) => setDialogQuoteId(open ? receiptQuoteId : undefined)}
        />
      )}
    </section>
  );
}
