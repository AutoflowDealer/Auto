"use client";

import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueries, type RequestForQueries } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { dateInputToUtcMs as dateInputToMs } from "@/lib/dateInput";
import { interpolate } from "@/lib/i18n/interpolate";
import { moneyDisplayLabel, moneyDisplayScale } from "@/lib/moneyDisplay";
import { reportWidgetError } from "@/components/layout/OptionalWidgetBoundary";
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
import type { Track } from "../cheques/useUnanswered";
import { useLetGo } from "../page/useLetGo";
import { reviewedChequeRow, toastChequeActionError } from "./collectionActionErrorMessage";
import { todayInput, type ChequeRow } from "./collectionShared";

const field = "grid gap-1.5 text-sm font-medium";
type Props = Readonly<{
  cheque: ChequeRow | null;
  /** The window can be left while it saves: whoever opens it keeps the cheque from being sent again. */
  track: Track;
  onOpenChange: (open: boolean) => void;
}>;

/**
 * The dealership's currency. It needs `view:finance` only: accountants may not read the settings. `useQueries` hands a
 * failure back where `useQuery` throws it, so that one stays in the window, with what was typed there.
 */
function useDealershipCurrency(orgId: Id<"organizations"> | null) {
  const [letGo, askAgain] = useLetGo();
  const queries = useMemo(
    (): RequestForQueries =>
      letGo || !orgId ? {} : { currency: { query: api.manualJournalCurrency.getManualJournalOrgCurrency, args: { orgId } } },
    [orgId, letGo],
  );
  const answer: string | Error | undefined = useQueries(queries).currency;
  const failure = answer instanceof Error ? answer : null;
  useEffect(() => {
    if (failure) reportWidgetError("cheque-replacement-currency", failure);
  }, [failure]);
  return { dealership: answer instanceof Error ? undefined : answer, failed: failure !== null, askAgain };
}

/** What replaces one cheque. It lives as long as the window is open for that cheque, so nothing typed reaches the next one. */
function Replacement({ cheque, track, onOpenChange }: Omit<Props, "cheque"> & Readonly<{ cheque: ChequeRow }>) {
  const { activeOrgId } = useOrg();
  const { t, locale } = useLanguage();
  const replaceCheque = useMutation(api.collections.replaceCheque);
  const [bank, setBank] = useState("");
  const [chequeNumber, setChequeNumber] = useState("");
  const [chequeDate, setChequeDate] = useState(todayInput);
  const [amount, setAmount] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const { dealership, failed, askAgain } = useDealershipCurrency(activeOrgId);
  // The server records what replaces a customer's cheque in the dealership's currency, whatever the old cheque carried.
  // An amount typed while another one stood beside it is typed again.
  const [shown, setShown] = useState(dealership);
  if (dealership && dealership !== shown) {
    setShown(dealership);
    if (shown) setAmount("");
  }
  const currency = cheque.currency || dealership;
  const factorOf = (code: string) => 10 ** moneyDisplayScale(code);
  const isWorth = (code: string | undefined) => {
    const minor = code ? Math.round(Number(amount) * factorOf(code)) : 0;
    return Number.isSafeInteger(minor) && minor > 0;
  };
  // The server rounds what replaces a customer's cheque in the dealership's currency: it must not come to nothing there either.
  const amountCounts = isWorth(currency) && isWorth(dealership);

  async function submit() {
    if (!activeOrgId) return;
    setSubmitting(true);
    try {
      await track(replaceCheque({
        orgId: activeOrgId,
        chequeId: cheque._id, ...reviewedChequeRow(cheque),
        bank,
        chequeNumber,
        chequeDate: dateInputToMs(chequeDate),
        amount: Number(amount),
      }));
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
        <label className={field}>{dealership ? interpolate(t("ExpPrepaidAmountInput"), { currency: moneyDisplayLabel(dealership, locale) }) : t("Amount" as any)}<Input type="number" min="0" step={currency ? 1 / factorOf(currency) : "any"} value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      </div>
      {failed && (
        <div className="grid justify-items-start gap-2">
          <p role="alert" className="text-sm text-destructive">{t("ChequesCurrencyFailed")}</p>
          <Button variant="outline" onClick={askAgain}>{t("WorkRetry")}</Button>
        </div>
      )}
      {!failed && !dealership && <p role="status" className="text-sm text-muted-foreground">{t("ChequesCurrencyReading")}</p>}
      <DialogFooter>
        <Button variant="outline" onClick={() => onOpenChange(false)}>{t("Cancel" as any)}</Button>
        <Button onClick={submit} disabled={submitting || !bank || !chequeNumber || !amountCounts}>{submitting ? t("Saving" as any) : t("Replace" as any)}</Button>
      </DialogFooter>
    </>
  );
}

export function ReplaceChequeDialog({ cheque, track, onOpenChange }: Props) {
  const { t } = useLanguage();
  return (
    <Dialog open={!!cheque} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t("Close")}>
        <DialogHeader>
          <DialogTitle>{t("ReplacementCheque" as any)}</DialogTitle>
          <DialogDescription>{cheque?.bank} #{cheque?.chequeNumber}</DialogDescription>
        </DialogHeader>
        {cheque && <Replacement key={cheque._id} cheque={cheque} track={track} onOpenChange={onOpenChange} />}
      </DialogContent>
    </Dialog>
  );
}
