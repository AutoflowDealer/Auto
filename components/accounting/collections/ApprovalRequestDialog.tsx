"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Id } from "@/convex/_generated/dataModel";
import { dateInputToUtcMs as dateInputToMs } from "@/lib/dateInput";
import { useOrg } from "@/components/providers/OrgProvider";
import { isChosenMethod } from "@/components/payments/paymentMethod";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { toast } from "@/components/ui/sonner";
import { ReceiptBankSelect, useReceiptBankOptions } from "../ReceiptBankSelect";
import { debtActionErrorMessage } from "./collectionActionErrorMessage";
import { collectionLabel } from "./collectionLabels";
import { todayInput, type ReceivableRow } from "./collectionShared";

type DisbursementMethod = "CASH" | "BANK_TRANSFER" | "CHEQUE" | "CARD";

type ApprovalReceivable = Pick<ReceivableRow, "_id" | "customerName" | "title">;

type ApprovalRequestDialogProps = {
  target: { receivable: ApprovalReceivable; type: "REFUND" | "RESCHEDULE" | "CANCEL_RECEIVABLE" } | null;
  /** As in PaymentDialog. */
  movedSince?: () => string | null;
  onOpenChange: (open: boolean) => void;
};

/**
 * SCRUM-469: keyed by the target so every open is a NEW intent. The dialog is
 * permanently mounted, so without the key the refund method (and amount, reason,
 * date) typed for one receivable survived Cancel into the next. The key returns
 * to "closed" when the dialog closes, so reopening the same receivable is fresh too.
 */
export function KeyedApprovalRequestDialog(props: ApprovalRequestDialogProps) {
  const { target } = props;
  return <ApprovalRequestDialog key={target ? `${target.receivable._id}:${target.type}` : "closed"} {...props} />;
}

export function ApprovalRequestDialog({ target, movedSince, onOpenChange }: ApprovalRequestDialogProps) {
  const { activeOrgId } = useOrg();
  const { t, locale } = useLanguage();
  const requestApproval = useMutation(api.collections.requestApproval);
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState(todayInput);
  // SCRUM-469: a refund's method is chosen, never assumed - it picks the account
  // the money is paid out of, and an unstated one used to be sent as CASH.
  const [disbursementMethod, setDisbursementMethod] = useState<DisbursementMethod | undefined>(undefined);
  const [refundBankAccountId, setRefundBankAccountId] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const refundMethodMissing = target?.type === "REFUND" && !isChosenMethod(disbursementMethod);
  const refundNeedsBank = target?.type === "REFUND" && isChosenMethod(disbursementMethod) && disbursementMethod !== "CASH";
  const refundBankOptions = useReceiptBankOptions(activeOrgId ?? undefined, !!refundNeedsBank, refundBankAccountId);

  async function submit() {
    if (!activeOrgId || !target) return;
    if (refundMethodMissing) return;
    if (refundNeedsBank && !refundBankOptions.chosenOffered) return;
    const moved = movedSince?.();
    if (moved) return void toast.error(moved);
    setSubmitting(true);
    try {
      await requestApproval({
        orgId: activeOrgId,
        receivableId: target.receivable._id,
        requestType: target.type,
        requestedAmount: target.type === "REFUND" ? Number(amount) : undefined,
        requestedDueDate: target.type === "RESCHEDULE" ? dateInputToMs(dueDate) : undefined,
        disbursementMethod: target.type === "REFUND" ? disbursementMethod : undefined,
        bankAccountId: refundNeedsBank ? refundBankAccountId as Id<"bankAccounts"> : undefined,
        reason,
      });
      toast.success(t("CollectionToastApprovalSubmitted" as any));
      onOpenChange(false);
      setAmount("");
      setReason("");
      setDisbursementMethod(undefined);
      setRefundBankAccountId("");
    } catch (error) {
      toast.error(debtActionErrorMessage(error, locale, t));
    } finally {
      setSubmitting(false);
    }
  }

  const disbursementLabels: Record<DisbursementMethod, string> = {
    CASH: collectionLabel(t, "CASH"),
    BANK_TRANSFER: collectionLabel(t, "BANK_TRANSFER"),
    CHEQUE: collectionLabel(t, "CHEQUE"),
    CARD: collectionLabel(t, "CARD"),
  };

  return (
    <Dialog open={!!target} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{target ? collectionLabel(t, target.type) : t("ApprovalRequest" as any)}</DialogTitle>
          <DialogDescription>{target?.receivable.customerName} · {target?.receivable.title}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          {target?.type === "REFUND" && (
            <>
              <Input type="number" min="0" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder={t("RefundAmount" as any)} />
              <Select value={disbursementMethod ?? ""} onValueChange={(v) => setDisbursementMethod(v as DisbursementMethod)}>
                <SelectTrigger aria-label={t("PaymentMethodLabel" as any)}>
                  <SelectValue placeholder={t("RefundChooseMethod" as any)} />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(disbursementLabels) as DisbursementMethod[]).map((method) => (
                    <SelectItem key={method} value={method}>{disbursementLabels[method]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {refundNeedsBank && <ReceiptBankSelect value={refundBankAccountId} onChange={setRefundBankAccountId} bankOptions={refundBankOptions} />}
              {refundMethodMissing && (
                <p className="text-sm font-medium text-destructive" role="status">{t("RefundMethodRequired" as any)}</p>
              )}
            </>
          )}
          {target?.type === "RESCHEDULE" && <Input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} />}
          <Textarea value={reason} onChange={(event) => setReason(event.target.value)} placeholder={t("Reason" as any)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t("Cancel" as any)}</Button>
          <Button onClick={submit} disabled={submitting || !reason || (target?.type === "REFUND" && !amount) || refundMethodMissing || (refundNeedsBank && !refundBankOptions.chosenOffered)}>{submitting ? t("Submitting" as any) : t("Submit" as any)}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
