"use client";

import { useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { dateInputToUtcMs as dateInputToMs } from "@/lib/dateInput";
import { useOrg } from "@/components/providers/OrgProvider";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useCurrencyFormatter } from "@/hooks/useCurrencyFormatter";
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
import { interpolate } from "@/lib/i18n/interpolate";
import { collectionActionErrorMessage } from "./collectionActionErrorMessage";
import { todayInput } from "./collectionShared";

export function ReconciliationDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { activeOrgId } = useOrg();
  const { t, locale } = useLanguage();
  const submitReconciliation = useMutation(api.collections.submitCashierReconciliation);
  const [businessDate, setBusinessDate] = useState(todayInput);
  const [countedCash, setCountedCash] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);
  const draft = useQuery(
    api.collections.getReconciliationDraft,
    activeOrgId && open ? { orgId: activeOrgId, businessDate: dateInputToMs(businessDate) } : "skip"
  );
  const formatCurrency = useCurrencyFormatter();

  let draftDescription: React.ReactNode = t("LoadingExpectedCash" as any);
  if (draft?.complete) {
    draftDescription = interpolate(t("CashierReconciliationDraftDesc" as any), { count: draft.paymentCount, amount: formatCurrency(draft.expectedCash) });
  } else if (draft) {
    draftDescription = (
      <span role="alert" className="font-medium text-destructive">
        {t((draft.reason === "DATE_UNCERTAIN" ? "CashierReconciliationDateUncertain" : "CashierReconciliationIncomplete") as any)}
      </span>
    );
  }

  async function submit() {
    if (!activeOrgId) return;
    setSubmitting(true);
    try {
      idempotencyKeyRef.current ??= `cashier-reconciliation:${crypto.randomUUID()}`;
      await submitReconciliation({
        orgId: activeOrgId,
        businessDate: dateInputToMs(businessDate),
        countedCash: Number(countedCash),
        notes: notes || undefined,
        idempotencyKey: idempotencyKeyRef.current,
      });
      toast.success(t("CollectionToastReconciliationSubmitted" as any));
      idempotencyKeyRef.current = null;
      onOpenChange(false);
      setCountedCash("");
      setNotes("");
    } catch (error) {
      toast.error(collectionActionErrorMessage(error, locale, t));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("CashierReconciliation" as any)}</DialogTitle>
          <DialogDescription>{draftDescription}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Input type="date" value={businessDate} onChange={(event) => setBusinessDate(event.target.value)} />
          <Input type="number" min="0" step="0.01" value={countedCash} onChange={(event) => setCountedCash(event.target.value)} placeholder={t("CountedCash" as any)} />
          <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder={t("NotesLabel" as any)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>{t("Cancel" as any)}</Button>
          <Button onClick={submit} disabled={submitting || !countedCash || draft?.complete !== true}>{submitting ? t("Submitting" as any) : t("Submit" as any)}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
