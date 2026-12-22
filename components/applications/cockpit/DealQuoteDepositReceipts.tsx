"use client";

import { useState, type ReactNode } from "react";
import { useQuery } from "convex/react";
import { HandCoins } from "lucide-react";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { DepositReceiptVouchers } from "@/components/deposits/DepositReceiptVouchers";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { RecordDepositDialog } from "@/components/sales/wizard/components/RecordDepositDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";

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
export function DealQuoteDepositReceipts(props: SectionProps) {
  const { t } = useLanguage();
  const { orgId, quoteId, receiptQuoteId, dialogQuoteId, onDialogQuoteIdChange } = props;
  return (
    <>
      {/* SCRUM-1199: only the receipts list can fail. Recording a deposit needs nothing from it. */}
      <MoneySurfaceErrorBoundary key={`${orgId}:${quoteId}`}
        fallback={
          <ReceiptsSection {...props} hasDeposits={false}>
            <p role="alert" className="text-sm text-destructive">{t("DealDepositReceiptsLoadFailed")}</p>
          </ReceiptsSection>
        }>
        <DepositReceiptsRead {...props} />
      </MoneySurfaceErrorBoundary>
      {receiptQuoteId && (
        <DepositForm
          key={`${orgId}:${receiptQuoteId}`}
          quoteId={receiptQuoteId}
          open={dialogQuoteId === receiptQuoteId}
          onOpenChange={(open) => onDialogQuoteIdChange(open ? receiptQuoteId : undefined)}
        />
      )}
    </>
  );
}

/**
 * SCRUM-1199: the dialog makes its own reads, so it fails on its own. Closing the failure
 * message mounts the form afresh: the next open, from either button, reads again.
 */
function DepositForm({ quoteId, open, onOpenChange }: Readonly<{
  quoteId: Id<"quotes">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}>) {
  const { t } = useLanguage();
  const [attempt, setAttempt] = useState(0);
  const dismiss = () => {
    setAttempt((previous) => previous + 1);
    onOpenChange(false);
  };
  return (
    <MoneySurfaceErrorBoundary key={attempt}
      fallback={
        <Dialog open={open} onOpenChange={dismiss}>
          <DialogContent className="max-w-md">
            <DialogHeader>
              <DialogTitle>{t("DealDepositFormLoadFailedTitle")}</DialogTitle>
              <DialogDescription role="alert">{t("DealDepositFormLoadFailed")}</DialogDescription>
            </DialogHeader>
            <Button type="button" variant="outline" onClick={dismiss}>{t("Close")}</Button>
          </DialogContent>
        </Dialog>
      }>
      <RecordDepositDialog quoteId={quoteId} open={open} onOpenChange={onOpenChange} />
    </MoneySurfaceErrorBoundary>
  );
}

type SectionProps = DealQuoteDepositReceiptsProps & Readonly<{
  dialogQuoteId: Id<"quotes"> | undefined;
  onDialogQuoteIdChange: (quoteId: Id<"quotes"> | undefined) => void;
}>;

function ReceiptsSection({
  receiptQuoteId, canRecord, hasPendingRequest, onDialogQuoteIdChange, hasDeposits, children,
}: SectionProps & Readonly<{ hasDeposits: boolean; children?: ReactNode }>) {
  const { t } = useLanguage();
  const recordKey = hasDeposits ? "RecordAdditionalDeposit" : "RecordDeposit";
  const requestKey = hasDeposits ? "RequestAdditionalDeposit" : "RequestDeposit";
  return (
    <section aria-label={t("DepositReceiptHistory")} className="space-y-3 rounded-md border px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-sm font-semibold">{t("DepositReceiptHistory")}</h3>
        {receiptQuoteId && (
          <Button type="button" variant="outline" disabled={hasPendingRequest} onClick={() => onDialogQuoteIdChange(receiptQuoteId)}>
            <HandCoins className="size-4" aria-hidden />
            {t(canRecord ? recordKey : requestKey)}
          </Button>
        )}
      </div>
      {children}
    </section>
  );
}

function DepositReceiptsRead(props: SectionProps) {
  const { orgId, quoteId, receiptQuoteId } = props;
  const history = useQuery(api.paymentVouchers.listQuoteReceipts, { orgId, quoteId });
  const deposits = history?.receipts ?? [];
  const brandingArgs = deposits.length ? { orgId } : "skip";
  const settings = useQuery(api.orgSettings.get, brandingArgs);
  const logoUrl = useQuery(api.orgSettings.getLogoUrl, brandingArgs);
  if (!receiptQuoteId && deposits.length === 0) return null;

  return (
    <ReceiptsSection {...props} hasDeposits={deposits.length > 0}>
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
    </ReceiptsSection>
  );
}
