"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { dateInputToUtcMs as dateInputToMs, todayDateInput } from "@/lib/dateInput";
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
import { toast } from "@/components/ui/sonner";
import { debtActionErrorMessage } from "./collectionActionErrorMessage";
import type { ReceivableRow } from "./collectionShared";

type ChequeReceivable = Pick<ReceivableRow, "_id" | "customerId" | "vehicleId" | "saleId" | "customerName">;

/** `movedSince` is as in PaymentDialog. */
export function ChequeDialog({ receivable, movedSince, onOpenChange }: { receivable: ChequeReceivable | null; movedSince?: () => string | null; onOpenChange: (open: boolean) => void }) {
  const { activeOrgId } = useOrg();
  const { t, locale } = useLanguage();
  const registerCheque = useMutation(api.collections.registerCheque);
  const [bank, setBank] = useState("");
  const [chequeNumber, setChequeNumber] = useState("");
  const [chequeDate, setChequeDate] = useState(todayDateInput);
  const [amount, setAmount] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    if (!activeOrgId || !receivable) return;
    const moved = movedSince?.();
    if (moved) return void toast.error(moved);
    setSubmitting(true);
    try {
      await registerCheque({
        orgId: activeOrgId,
        receivableId: receivable._id,
        customerId: receivable.customerId,
        vehicleId: receivable.vehicleId,
        saleId: receivable.saleId,
        bank,
        chequeNumber,
        chequeDate: dateInputToMs(chequeDate),
        amount: Number(amount),
        notes: notes || undefined,
      });
      toast.success(t("CollectionToastChequeRegistered" as any));
      onOpenChange(false);
      setBank("");
      setChequeNumber("");
      setAmount("");
      setNotes("");
    } catch (error) {
      toast.error(debtActionErrorMessage(error, locale, t));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={!!receivable} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("RegisterPostDatedCheque" as any)}</DialogTitle>
          <DialogDescription>{receivable?.customerName}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input value={bank} onChange={(event) => setBank(event.target.value)} placeholder={t("Bank" as any)} />
          <Input value={chequeNumber} onChange={(event) => setChequeNumber(event.target.value)} placeholder={t("ChequeNumber" as any)} />
          <Input type="date" value={chequeDate} onChange={(event) => setChequeDate(event.target.value)} />
          <Input type="number" min="0" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder={t("Amount" as any)} />
          <Textarea className="sm:col-span-2" value={notes} onChange={(event) => setNotes(event.target.value)} placeholder={t("NotesLabel" as any)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t("Cancel" as any)}</Button>
          <Button onClick={submit} disabled={submitting || !bank || !chequeNumber || !amount}>{submitting ? t("Saving" as any) : t("Register" as any)}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
