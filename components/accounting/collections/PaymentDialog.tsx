"use client";

import { useState } from "react";
import { useMutation } from "convex/react";
import { api } from "@/convex/_generated/api";
import { Doc, Id } from "@/convex/_generated/dataModel";
import { dateInputToUtcMs as dateInputToMs, todayDateInput } from "@/lib/dateInput";
import { getErrorMessage, isConvexError } from "@/lib/errors";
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
import { debtActionErrorMessage } from "./collectionActionErrorMessage";
import { collectionLabel } from "./collectionLabels";
import type { ReceivableRow } from "./collectionShared";
import { debtRefusalKey } from "./debtRefusals";

type PaymentReceivable = Pick<ReceivableRow, "_id" | "customerName" | "title" | "outstandingAmount">;
type PaymentDialogProps = {
  receivable: PaymentReceivable | null;
  /** Asked when it is sent: what to say instead, when the debt is no longer what it was when the window opened. */
  movedSince?: () => string | null;
  onOpenChange: (open: boolean) => void;
};

/** What the window holds, as it was typed. */
type Typed = Readonly<{ amount: string; method: string; bankAccountId: string; paymentDate: string; reference: string; notes: string }>;
/**
 * A payment of this debt that was sent and may be recorded. `waiting`: nothing was heard back, so the only thing to
 * send is the same one again. `unclear`: sending it again was refused, which does not say what became of the first.
 */
type Earlier = Readonly<{ state: "waiting"; typed: Typed } | { state: "unclear" }>;

/** The server already holds a payment under this identity, with other details (convex/utils/idempotency.ts). */
const sentBefore = (error: unknown) => getErrorMessage(error).includes("Idempotency key reused with different request content");
/**
 * What a refusal says about the payment sent before it. These two are decided after the server looked for that payment
 * (convex/collections/paymentRecording.ts), so it was not recorded. The others may be decided before it looks.
 */
function earlierAfter(error: unknown, before: Earlier | undefined): Earlier | undefined {
  const refusal = debtRefusalKey(getErrorMessage(error));
  if (refusal === "DuesRefusedBusy") return before;
  if (refusal === "DuesRefusedMore" || refusal === "DuesRefusedClosed") return undefined;
  return before || sentBefore(error) ? { state: "unclear" } : undefined;
}

/**
 * Keyed by the debt, so each one opens with nothing typed. The identities of the payments live outside that key, and so
 * does a payment whose answer was lost: it is sent again as the same command with the same details, also after the
 * window was closed or another debt was paid. An identity is only given up once its payment succeeded, so whatever is
 * sent for the debt until then, the server records at most one payment.
 */
export function PaymentDialog(props: PaymentDialogProps) {
  const command = useCommandIdentity();
  const [earlier, setEarlier] = useState<Readonly<Record<string, Earlier | undefined>>>({});
  const id = props.receivable?._id ?? "closed";
  return (
    <PaymentForm
      key={id}
      command={command}
      earlier={earlier[id]}
      onEarlier={(next) => setEarlier((all) => ({ ...all, [id]: next }))}
      {...props}
    />
  );
}

function PaymentForm({ command, earlier, onEarlier, receivable, movedSince, onOpenChange }: PaymentDialogProps & {
  command: CommandIdentity;
  earlier: Earlier | undefined;
  onEarlier: (next: Earlier | undefined) => void;
}) {
  const { activeOrgId } = useOrg();
  const { t, locale } = useLanguage();
  const recordPayment = useMutation(api.collections.recordPayment);
  // What was sent, for as long as nothing was heard back. It is shown and sent again in place of what the fields hold.
  const sent = earlier?.state === "waiting" ? earlier.typed : undefined;
  const waiting = sent !== undefined;
  const [draft, setTyped] = useState<Typed>(
    () => sent ?? { amount: "", method: "CASH", bankAccountId: "", paymentDate: todayDateInput(), reference: "", notes: "" },
  );
  const [submitting, setSubmitting] = useState(false);
  const locked = waiting || submitting;
  const typed = sent ?? draft;
  const { amount, method, bankAccountId, paymentDate, reference, notes } = typed;
  const change = (part: Partial<Typed>) => setTyped((now) => ({ ...now, ...part }));
  const needsBank = method === "BANK_TRANSFER" || method === "CARD";
  const bankOptions = useReceiptBankOptions(activeOrgId ?? undefined, needsBank && !!receivable, bankAccountId);
  const bankMissing = needsBank && !bankOptions.chosenOffered;

  async function submit() {
    if (!activeOrgId || !receivable) return;
    // What the page shows now may already hold a payment that waits for its answer, so it is not held against it.
    if (!waiting) {
      if (bankMissing) return;
      const moved = movedSince?.();
      if (moved) return void toast.error(moved);
    }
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
      onEarlier(undefined);
      toast.success(t("CollectionToastPaymentRecorded" as any));
      onOpenChange(false);
    } catch (error) {
      if (!isConvexError(error)) {
        console.error(error);
        onEarlier({ state: "waiting", typed });
      } else {
        onEarlier(earlierAfter(error, earlier));
        if (!sentBefore(error)) toast.error(debtActionErrorMessage(error, locale, t));
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={!!receivable} onOpenChange={(open) => { if (open || !submitting) onOpenChange(open); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("RecordPayment" as any)}</DialogTitle>
          <DialogDescription>{receivable?.customerName} · {receivable?.title}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Input type="number" min="0" step="0.01" disabled={locked} value={amount} onChange={(event) => change({ amount: event.target.value })} placeholder={`${t("AmountDue" as any)} ${receivable?.outstandingAmount ?? ""}`} />
          <Select value={method} disabled={locked} onValueChange={(next) => change({ method: next })}>
            <SelectTrigger aria-label={t("PaymentMethodLabel")}><SelectValue /></SelectTrigger>
            <SelectContent>
              {["CASH", "BANK_TRANSFER", "CARD"].map((value) => (
                <SelectItem key={value} value={value}>{collectionLabel(t, value)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          {needsBank && <ReceiptBankSelect value={bankAccountId} disabled={locked} onChange={(next) => change({ bankAccountId: next })} bankOptions={bankOptions} />}
          <Input type="date" disabled={locked} value={paymentDate} onChange={(event) => change({ paymentDate: event.target.value })} />
          <Input disabled={locked} value={reference} onChange={(event) => change({ reference: event.target.value })} placeholder={t("Reference" as any)} />
          <Textarea disabled={locked} value={notes} onChange={(event) => change({ notes: event.target.value })} placeholder={t("NotesLabel" as any)} />
        </div>
        {earlier && <p role="alert" className="text-sm text-destructive">{t(waiting ? "DuesPaidUnheard" : "DuesPaidBefore")}</p>}
        <DialogFooter>
          <Button variant="outline" disabled={submitting} onClick={() => onOpenChange(false)}>{t("Cancel" as any)}</Button>
          <Button onClick={submit} disabled={submitting || (!waiting && (!amount || bankMissing))}>
            {submitting ? t("Saving" as any) : t((waiting ? "DuesSendAgain" : "Record") as any)}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
