"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Doc, Id } from "@/convex/_generated/dataModel";
import { dateInputToUtcMs as dateInputToMs } from "@/lib/dateInput";
import { useOrg } from "@/components/providers/OrgProvider";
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
import { useCommandIdentity, type CommandIdentity } from "@/hooks/useCommandIdentity";
import { ReceiptBankSelect, useReceiptBankOptions } from "../ReceiptBankSelect";
import { collectionActionErrorMessage } from "./collectionActionErrorMessage";
import { collectionLabel } from "./collectionLabels";
import { todayInput, type ReceivableRow } from "./collectionShared";

type PaymentReceivable = Pick<ReceivableRow, "_id" | "customerName" | "title" | "outstandingAmount">;
type PaymentDialogProps = { receivable: PaymentReceivable | null; onOpenChange: (open: boolean) => void };

/**
 * Keyed by the debt, so each one opens with nothing typed. The identities of the payments live outside that key: one
 * whose answer was lost is sent again as the same command, also after the window was closed or another debt was paid.
 */
export function PaymentDialog(props: PaymentDialogProps) {
  const command = useCommandIdentity();
  return <PaymentForm key={props.receivable?._id ?? "closed"} command={command} {...props} />;
}

function PaymentForm({ command, receivable, onOpenChange }: PaymentDialogProps & { command: CommandIdentity }) {
  const { activeOrgId } = useOrg();
  const { t, locale } = useLanguage();
  const recordPayment = useMutation(api.collections.recordPayment);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("CASH");
  const [paymentDate, setPaymentDate] = useState(todayInput);
  const [reference, setReference] = useState("");
  const [notes, setNotes] = useState("");
  const [bankAccountId, setBankAccountId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const needsBank = method === "BANK_TRANSFER" || method === "CARD";
  const bankOptions = useReceiptBankOptions(activeOrgId ?? undefined, needsBank && !!receivable, bankAccountId);

  async function submit() {
    if (!activeOrgId || !receivable) return;
    if (needsBank && !bankOptions.chosenOffered) return;
    const intent = `collection-payment:${receivable._id}`;
    setSubmitting(true);
    try {
      await recordPayment({
        orgId: activeOrgId,
        receivableId: receivable._id,
        amount: Number(amount),
        method: method as Doc<"collectionPayments">["method"],
        ...(needsBank ? { bankAccountId: bankAccountId as Id<"bankAccounts"> } : {}),
        paymentDate: dateInputToMs(paymentDate),
        reference: reference || undefined,
        notes: notes || undefined,
        idempotencyKey: command.for(intent),
      });
      command.retire(intent);
      toast.success(t("CollectionToastPaymentRecorded" as any));
      onOpenChange(false);
    } catch (error) {
      toast.error(collectionActionErrorMessage(error, locale, t));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={!!receivable} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("RecordPayment" as any)}</DialogTitle>
          <DialogDescription>{receivable?.customerName} · {receivable?.title}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Input type="number" min="0" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder={`${t("AmountDue" as any)} ${receivable?.outstandingAmount ?? ""}`} />
          <Select value={method} onValueChange={setMethod}>
            <SelectTrigger aria-label={t("PaymentMethodLabel")}><SelectValue /></SelectTrigger>
            <SelectContent>
              {["CASH", "BANK_TRANSFER", "CARD"].map((value) => (
                <SelectItem key={value} value={value}>{collectionLabel(t, value)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {needsBank && <ReceiptBankSelect value={bankAccountId} onChange={setBankAccountId} bankOptions={bankOptions} />}
          <Input type="date" value={paymentDate} onChange={(event) => setPaymentDate(event.target.value)} />
          <Input value={reference} onChange={(event) => setReference(event.target.value)} placeholder={t("Reference" as any)} />
          <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder={t("NotesLabel" as any)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t("Cancel" as any)}</Button>
          <Button onClick={submit} disabled={submitting || !amount || (needsBank && !bankOptions.chosenOffered)}>{submitting ? t("Saving" as any) : t("Record" as any)}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
