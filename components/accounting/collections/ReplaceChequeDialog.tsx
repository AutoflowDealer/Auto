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

const field = "grid gap-1.5 text-sm font-medium";

/** What replaces one cheque. It lives as long as the window is open for that cheque, so nothing typed reaches the next one. */
function Replacement({ cheque, submitting, setSubmitting, onOpenChange }: Readonly<{
  cheque: ChequeRow;
  submitting: boolean;
  setSubmitting: (submitting: boolean) => void;
  onOpenChange: (open: boolean) => void;
}>) {
  const { activeOrgId } = useOrg();
  const { t, locale } = useLanguage();
  const replaceCheque = useMutation(api.collections.replaceCheque);
  const [bank, setBank] = useState("");
  const [chequeNumber, setChequeNumber] = useState("");
  const [chequeDate, setChequeDate] = useState(todayInput);
  const [amount, setAmount] = useState("");

  async function submit() {
    if (!activeOrgId) return;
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
    } catch (error) {
      toastChequeActionError(error, locale, t, () => onOpenChange(false));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={field}>{t("Bank" as any)}<Input value={bank} onChange={(event) => setBank(event.target.value)} /></label>
        <label className={field}>{t("ChequeNumber" as any)}<Input value={chequeNumber} onChange={(event) => setChequeNumber(event.target.value)} /></label>
        <label className={field}>{t("ChequesField_date")}<Input type="date" value={chequeDate} onChange={(event) => setChequeDate(event.target.value)} /></label>
        <label className={field}>{t("Amount" as any)}<Input type="number" min="0" step="0.01" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      </div>
      <DialogFooter>
        <Button variant="outline" disabled={submitting} onClick={() => onOpenChange(false)}>{t("Cancel" as any)}</Button>
        <Button onClick={submit} disabled={submitting || !bank || !chequeNumber || !amount}>{submitting ? t("Saving" as any) : t("Replace" as any)}</Button>
      </DialogFooter>
    </>
  );
}

export function ReplaceChequeDialog({ cheque, onOpenChange }: { cheque: ChequeRow | null; onOpenChange: (open: boolean) => void }) {
  const { t } = useLanguage();
  // While it is saving the window stays: closed and opened again, it would send the same cheque twice.
  const [submitting, setSubmitting] = useState(false);
  return (
    <Dialog open={!!cheque} onOpenChange={(open) => { if (!submitting) onOpenChange(open); }}>
      <DialogContent closeLabel={t("Close")}>
        <DialogHeader>
          <DialogTitle>{t("ReplacementCheque" as any)}</DialogTitle>
          <DialogDescription>{cheque?.bank} #{cheque?.chequeNumber}</DialogDescription>
        </DialogHeader>
        {cheque && (
          <Replacement key={cheque._id} cheque={cheque} submitting={submitting} setSubmitting={setSubmitting} onOpenChange={onOpenChange} />
        )}
      </DialogContent>
    </Dialog>
  );
}
