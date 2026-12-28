"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { useOrg } from "@/components/providers/OrgProvider";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";
import { reviewedChequeRow, toastChequeActionError } from "./collectionActionErrorMessage";
import type { ChequeRow } from "./collectionShared";

/** Asks once more before a cheque is marked as deposited, and says what that does not change. Key it by the cheque. */
export function DepositChequeDialog({ cheque, who, amount, onOpenChange }: Readonly<{
  cheque: ChequeRow | null;
  /** Whose cheque it is and what it is written for, as its row says them. */
  who: string;
  amount: string;
  onOpenChange: (open: boolean) => void;
}>) {
  const { activeOrgId } = useOrg();
  const { t, locale } = useLanguage();
  const depositCheque = useMutation(api.collections.depositCheque);
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    if (!activeOrgId || !cheque) return;
    setSubmitting(true);
    try {
      await depositCheque({ orgId: activeOrgId, chequeId: cheque._id, ...reviewedChequeRow(cheque) });
      toast.success(t("CollectionToastChequeDeposited"));
      onOpenChange(false);
    } catch (error) {
      toastChequeActionError(error, locale, t, () => onOpenChange(false));
    } finally {
      setSubmitting(false);
    }
  }

  // While it is saving the window stays: closed and opened again, it would send the same cheque twice.
  return (
    <Dialog open={!!cheque} onOpenChange={(open) => { if (!submitting) onOpenChange(open); }}>
      <DialogContent closeLabel={t("Close")}>
        <DialogHeader>
          <DialogTitle>{t("ChequesDepositTitle")}</DialogTitle>
          <DialogDescription>
            <bdi>{cheque?.bank}</bdi> <bdi>#{cheque?.chequeNumber}</bdi>
          </DialogDescription>
        </DialogHeader>
        <p className="font-semibold">
          <bdi>{who}</bdi> · <bdi>{amount}</bdi>
        </p>
        <p className="text-sm text-muted-foreground">{t("ChequesDepositWhat")}</p>
        <DialogFooter>
          <Button variant="outline" disabled={submitting} onClick={() => onOpenChange(false)}>{t("Cancel")}</Button>
          <Button onClick={submit} disabled={submitting}>{submitting ? t("Saving") : t("ChequesDepositDo")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
