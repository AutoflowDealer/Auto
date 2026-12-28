"use client";

import { useRef, useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { useOrg } from "@/components/providers/OrgProvider";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "@/components/ui/sonner";
import { isConvexError } from "@/lib/errors";
import { ReceiptBankSelect, useReceiptBankOptions } from "../ReceiptBankSelect";
import type { Track } from "../cheques/useUnanswered";
import { reviewedChequeRow, toastChequeActionError } from "./collectionActionErrorMessage";
import type { ChequeRow } from "./collectionShared";

export function ReturnChequeDialog({ cheque, track, onOpenChange }: Readonly<{
  cheque: ChequeRow | null;
  /** The window can be left while it saves: whoever opens it keeps the cheque from being sent again. */
  track: Track;
  onOpenChange: (open: boolean) => void;
}>) {
  const { activeOrgId } = useOrg();
  const { t, locale } = useLanguage();
  const returnCheque = useMutation(api.collections.returnCheque);
  const returnClearedCheque = useMutation(api.collections.returnClearedCheque);
  const [reason, setReason] = useState("");
  const [bankFeeMinor, setBankFeeMinor] = useState("");
  const [bankFeeBankAccountId, setBankFeeBankAccountId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [uncertainReturn, setUncertainReturn] = useState(false);
  const [attemptedFeeBankName, setAttemptedFeeBankName] = useState("");
  const idempotencyKeyRef = useRef<string | null>(null);
  const feeNeedsBank = cheque?.status === "CLEARED" && Number(bankFeeMinor) > 0;
  const feeBankOptions = useReceiptBankOptions(activeOrgId ?? undefined, feeNeedsBank, bankFeeBankAccountId);

  async function submit() {
    if (!activeOrgId || !cheque) return;
    if (feeNeedsBank && !uncertainReturn && !feeBankOptions.chosenOffered) return;
    if (feeNeedsBank && !uncertainReturn) {
      setAttemptedFeeBankName(feeBankOptions.banks?.find((bank) => bank._id === bankFeeBankAccountId)?.name ?? bankFeeBankAccountId);
    }
    setSubmitting(true);
    try {
      if (cheque.status === "CLEARED") {
        idempotencyKeyRef.current ??= `return-cleared-cheque:${crypto.randomUUID()}`;
        await track(returnClearedCheque({
          orgId: activeOrgId,
          chequeId: cheque._id,
          returnReason: reason || undefined,
          bankFeeMinor: bankFeeMinor ? Number(bankFeeMinor) : undefined,
          bankFeeBankAccountId: feeNeedsBank ? bankFeeBankAccountId as Id<"bankAccounts"> : undefined,
          idempotencyKey: idempotencyKeyRef.current,
        }));
        idempotencyKeyRef.current = null;
        setUncertainReturn(false);
        setAttemptedFeeBankName("");
      } else {
        await track(returnCheque({ orgId: activeOrgId, chequeId: cheque._id, returnReason: reason || undefined, ...reviewedChequeRow(cheque) }));
      }
      toast.success(t("CollectionToastChequeReturned" as any));
      onOpenChange(false);
      setReason("");
      setBankFeeMinor("");
      setBankFeeBankAccountId("");
    } catch (error) {
      // A server refusal rolled back. A transport error might follow a commit.
      if (isConvexError(error)) {
        idempotencyKeyRef.current = null;
        setUncertainReturn(false);
        setAttemptedFeeBankName("");
      } else {
        // The server may have committed before the response was lost. Keep
        // every keyed economic input fixed while retrying the original command.
        if (cheque.status === "CLEARED") setUncertainReturn(true);
      }
      toastChequeActionError(error, locale, t, () => onOpenChange(false));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={!!cheque} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("ReturnCheque" as any)}</DialogTitle>
          <DialogDescription>{cheque?.bank} #{cheque?.chequeNumber}</DialogDescription>
        </DialogHeader>
        {cheque?.status === "CLEARED" && (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
            {t("ReturnClearedChequeWarning" as any)}
          </div>
        )}
        <Textarea value={reason} onChange={(event) => setReason(event.target.value)}
          disabled={submitting || uncertainReturn} placeholder={t("ReturnReason" as any)} />
        {cheque?.status === "CLEARED" && (
          <div className="space-y-2">
            <Label htmlFor="cheque-return-fee-amount">{t("BankFeeMinorOptional" as any)}</Label>
            <Input
              id="cheque-return-fee-amount"
              type="number"
              min="0"
              step="1"
              value={bankFeeMinor}
              onChange={(event) => setBankFeeMinor(event.target.value)}
              disabled={submitting || uncertainReturn}
              placeholder={t("BankFeeMinorOptional" as any)}
            />
          </div>
        )}
        {feeNeedsBank && <div className="space-y-2">
          <Label htmlFor="cheque-return-fee-bank">{t("ChequeReturnFeeBank" as any)}</Label>
          <ReceiptBankSelect id="cheque-return-fee-bank" ariaLabel={t("ChequeReturnFeeBank" as any)} value={bankFeeBankAccountId}
            onChange={setBankFeeBankAccountId} bankOptions={feeBankOptions} disabled={submitting || uncertainReturn} />
        </div>}
        {uncertainReturn && <p role="status" className="text-xs text-muted-foreground">
          {t("ChequeReturnRetrySameDetails" as any)} {feeNeedsBank && <bdi>{attemptedFeeBankName}</bdi>}
        </p>}
        <DialogFooter>
          <Button
            variant="outline"
            onClick={() => {
              idempotencyKeyRef.current = null;
              setUncertainReturn(false);
              setAttemptedFeeBankName("");
              onOpenChange(false);
            }}
          >
            {t("Cancel" as any)}
          </Button>
          <Button onClick={submit} disabled={submitting || (feeNeedsBank && !uncertainReturn && !feeBankOptions.chosenOffered)}>
            {submitting ? t("Saving" as any) : t("Return" as any)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
