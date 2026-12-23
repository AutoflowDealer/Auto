"use client";

import type { FunctionReturnType } from "convex/server";
import type { api } from "@/convex/_generated/api";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";
import { formatMoneyDisplay } from "@/lib/moneyDisplay";
import { formatChequeFace } from "@/lib/reviewedCheque";

export type SaleInvoiceCheque = FunctionReturnType<typeof api.collections.listSaleCustomerCheques>["page"][number];

/** One presented customer cheque on the sale invoice. */
export function DealInvoiceChequeRow({
  cheque,
  saleStatus,
  currency,
  currencyMatches,
  depositable,
  canManage,
  busy,
  onDeposit,
  onClear,
}: Readonly<{
  cheque: SaleInvoiceCheque;
  saleStatus: string;
  currency: string;
  currencyMatches: boolean;
  depositable: boolean;
  canManage: boolean;
  busy: boolean;
  onDeposit: () => void;
  onClear: () => void;
}>) {
  const { t, locale } = useLanguage();
  const held = cheque.status === "HELD";
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-md border p-2">
      <span><bdi dir="ltr">{cheque.bank} #{cheque.chequeNumber}</bdi></span>
      <bdi dir="ltr" className="tabular-nums">{formatChequeFace(cheque.face, locale) ?? formatMoneyDisplay(cheque.amount, currency, locale)}</bdi>
      <span>{t(held ? "DealReceiptChequeHeld" : "DealReceiptChequeDeposited")}</span>
      {saleStatus === "CANCELLED" && (
        <span className="text-muted-foreground">
          {t(held ? "RetainedCreditChequeCancelledHeld" : "RetainedCreditChequeBecomesCredit")}
        </span>
      )}
      {held && saleStatus === "COMPLETED" && currencyMatches && !depositable && (
        <span className="text-muted-foreground">{t("DealReceiptChequeExceedsInvoice")}</span>
      )}
      {canManage && (!held || depositable) && (
        <Button size="sm" variant="outline" disabled={busy} onClick={held ? onDeposit : onClear}>
          {t(held ? "DealReceiptDepositCheque" : "DealReceiptClearCheque")}
        </Button>
      )}
    </li>
  );
}
