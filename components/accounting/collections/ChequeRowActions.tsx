"use client";

import { Loader2 } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";

/** The buttons of one Collections cheque row. The server refuses what it must; this hides what can never apply. */
export function ChequeRowActions({
  cheque,
  isBusy,
  isDepositing,
  returnBlocked,
  onDeposit,
  onClear,
  onReturn,
  onReplace,
}: Readonly<{
  cheque: { status: string; isFinanceCompanyCheque?: boolean };
  isBusy: boolean;
  isDepositing: boolean;
  /** SCRUM-760: returning a cheque the bank already cleared is blocked for the pilot. */
  returnBlocked: boolean;
  onDeposit: () => void;
  onClear: () => void;
  onReturn: () => void;
  onReplace: () => void;
}>) {
  const { t } = useLanguage();
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex justify-end gap-1">
        <Button size="sm" variant="outline" disabled={cheque.status !== "HELD" || isBusy} onClick={onDeposit}>
          {isDepositing && <Loader2 className="me-1 h-3.5 w-3.5 animate-spin" />}
          {t("Deposit" as any)}
        </Button>
        {!cheque.isFinanceCompanyCheque && (
          <Button
            size="sm"
            variant="outline"
            disabled={(cheque.status !== "HELD" && cheque.status !== "DEPOSITED") || isBusy}
            onClick={onClear}
          >
            {t("Clear" as any)}
          </Button>
        )}
        {!(cheque.isFinanceCompanyCheque && cheque.status === "CLEARED") && (
          <Button
            size="sm"
            variant="outline"
            disabled={["RETURNED", "REPLACED", "CANCELLED"].includes(cheque.status) || isBusy || returnBlocked}
            onClick={onReturn}
          >
            {t("Return" as any)}
          </Button>
        )}
        {returnBlocked && !cheque.isFinanceCompanyCheque && (
          <span className="text-xs text-muted-foreground" data-testid="cheque-return-pilot-disabled">
            {t("ServerError_CLEARED_CHEQUE_RETURN_PILOT_DISABLED" as any)}
          </span>
        )}
        {!cheque.isFinanceCompanyCheque && (
          <Button
            size="sm"
            variant="outline"
            disabled={["CLEARED", "CANCELLED"].includes(cheque.status) || isBusy}
            onClick={onReplace}
          >
            {t("Replace" as any)}
          </Button>
        )}
      </div>
      {cheque.isFinanceCompanyCheque && (
        <span className="text-xs text-muted-foreground">{t("FcHandledFromDeal" as any)}</span>
      )}
    </div>
  );
}
