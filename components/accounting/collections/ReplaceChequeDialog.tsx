"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { dateInputToUtcMs as dateInputToMs } from "@/lib/dateInput";
import { useOrg } from "@/components/providers/OrgProvider";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
import { todayInput, type ChequeRow } from "./collectionShared";

export function ReplaceChequeDialog({ cheque, onOpenChange }: { cheque: ChequeRow | null; onOpenChange: (open: boolean) => void }) {
  const { activeOrgId } = useOrg();
  const { t, locale } = useLanguage();
  const replaceCheque = useMutation(api.collections.replaceCheque);
  const [bank, setBank] = useState("");
  const [chequeNumber, setChequeNumber] = useState("");
  const [chequeDate, setChequeDate] = useState(todayInput);
  const [amount, setAmount] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function submit() {
    if (!activeOrgId || !cheque) return;
    setSubmitting(true);
    try {
      await replaceCheque({
        orgId: activeOrgId,
        chequeId: cheque._id, ...reviewedChequeRow(cheque),
        bank,
        chequeNumber,
        chequeDate: dateInputToMs(chequeDate),
        amount: Number(amount),
      });
      toast.success(t("CollectionToastReplacementChequeRegistered" as any));
      onOpenChange(false);
      setBank("");
      setChequeNumber("");
      setAmount("");
    } catch (error) {
      toastChequeActionError(error, locale, t, () => onOpenChange(false));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={!!cheque} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("ReplacementCheque" as any)}</DialogTitle>
          <DialogDescription>{cheque?.bank} #{cheque?.chequeNumber}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input value={bank} onChange={(event) => setBank(event.target.value)} placeholder={t("Bank" as any)} />
          <Input value={chequeNumber} onChange={(event) => setChequeNumber(event.target.value)} placeholder={t("ChequeNumber" as any)} />
          <Input type="date" value={chequeDate} onChange={(event) => setChequeDate(event.target.value)} />
          <Input type="number" min="0" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} placeholder={t("Amount" as any)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t("Cancel" as any)}</Button>
          <Button onClick={submit} disabled={submitting || !bank || !chequeNumber || !amount}>{submitting ? t("Saving" as any) : t("Replace" as any)}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
