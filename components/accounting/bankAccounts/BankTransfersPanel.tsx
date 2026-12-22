"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { FunctionReturnType } from "convex/server";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/sonner";
import { useCommandIdentity } from "@/hooks/useCommandIdentity";
import { economicDateInputToMs, economicTodayDateInput, msToDateInput } from "@/lib/dateInput";
import { formatExactMinorAmount, moneyDisplayLabel } from "@/lib/moneyDisplay";
import { RecordTransferDialog, type TransferAccount } from "./RecordTransferDialog";

type Transfer = NonNullable<FunctionReturnType<typeof api.bankTransfers.recent>>["transfers"][number];

const SECTION_ID = "bank-transfers";

function ReverseTransferDialog({ orgId, transfer, close }: {
  orgId: Id<"organizations">; transfer: Transfer; close: () => void;
}) {
  const { t, isRtl } = useLanguage();
  const reverse = useMutation(api.bankTransfers.reverse);
  const command = useCommandIdentity();
  const field = useId();
  const [date, setDate] = useState(economicTodayDateInput);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const transferDay = msToDateInput(transfer.accountingDate);
  const today = economicTodayDateInput();
  const selectedAccountingDate = date === transferDay ? transfer.accountingDate : economicDateInputToMs(date);
  const validDate = Number.isSafeInteger(selectedAccountingDate) && date >= transferDay && date <= today;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const explanation = reason.trim();
    const accountingDate = selectedAccountingDate;
    if (busy || !explanation || !validDate || typeof accountingDate !== "number") return;
    const eventId = transfer.eventId;
    const intent = JSON.stringify([orgId, eventId, accountingDate, explanation]);
    const idempotencyKey = command.for(intent);
    if (typeof idempotencyKey !== "string") return;
    setBusy(true);
    try {
      await reverse({ orgId, eventId, accountingDate, reason: explanation, idempotencyKey });
      command.retire(intent);
      toast.success(t("BankTransferReversed"));
      close();
    } catch {
      toast.error(t("BankTransferReverseFailed"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={value => { if (!value && !busy) close(); }}>
      <DialogContent dir={isRtl ? "rtl" : "ltr"}>
        <DialogHeader>
          <DialogTitle>{t("BankTransferReverse")}</DialogTitle>
          <DialogDescription>{t("BankTransferReversalHelp")} <bdi>{transfer.reference}</bdi></DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor={field + "-date"}>{t("BankTransferDate")}</Label>
            <Input id={field + "-date"} type="date" min={transferDay} max={today} value={date}
              onChange={event => setDate(event.target.value)} required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={field + "-reason"}>{t("BankTransferReversalReason")}</Label>
            <Input id={field + "-reason"} value={reason} onChange={event => setReason(event.target.value)} maxLength={500} required />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" disabled={busy} onClick={close}>{t("Cancel")}</Button>
            <Button type="submit" variant="destructive" disabled={busy || !reason.trim() || !validDate}>
              {t("BankTransferReverse")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function BankTransfersPanel({ orgId, accounts, canManageFinance }: {
  orgId: Id<"organizations">; accounts: TransferAccount[]; canManageFinance: boolean;
}) {
  const { t, locale } = useLanguage();
  const activeAccounts = accounts.filter(account => account.isActive);
  const [cursors, setCursors] = useState<string[]>([]);
  const history = useQuery(api.bankTransfers.recent, { orgId, cursor: cursors.at(-1) });
  const [reversing, setReversing] = useState<Transfer | null>(null);
  const panel = useRef<HTMLElement>(null);
  // A link to #bank-transfers arrives before the bank accounts load and this
  // section exists, so the browser finds nothing to scroll to. Do it on arrival.
  useEffect(() => {
    if (window.location.hash === `#${SECTION_ID}`) panel.current?.scrollIntoView?.({ block: "start" });
  }, []);
  const cash = t("DashboardCashOnHand");
  const nextCursor = history?.nextCursor;
  const ledgerDate = new Intl.DateTimeFormat(locale === "ar" ? "ar-u-nu-latn" : "en-GB", {
    timeZone: "UTC", day: "numeric", month: "short", year: "numeric",
  });
  return (
    <section ref={panel} id={SECTION_ID} className="scroll-mt-4 space-y-3 rounded-md border p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-semibold">{t("BankTransfers")}</h3>
        {canManageFinance && <RecordTransferDialog orgId={orgId} accounts={activeAccounts} trigger={
          <Button type="button" size="sm" disabled={!activeAccounts.length}>{t("BankTransferRecord")}</Button>} />}
      </div>
      {history === undefined ? <p className="text-sm text-muted-foreground">{t("Loading")}</p>
        : history === null ? <p className="text-sm text-muted-foreground">{t("BankTransferHistoryUnavailable")}</p>
        : history.transfers.length ? (
          <ul className="divide-y">
            {history.transfers.map(transfer => (
              <li key={transfer.eventId} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
                <div className="min-w-0 space-y-1">
                  <div className="break-words font-medium">
                    {t("BankTransferFrom")} <bdi>{transfer.fromBankName ?? cash}</bdi>{" · "}
                    {t("BankTransferTo")} <bdi>{transfer.toBankName ?? cash}</bdi>
                  </div>
                  <div className="break-words text-muted-foreground">
                    <bdi>{transfer.reference}</bdi>{" · "}<bdi>{ledgerDate.format(transfer.accountingDate)}</bdi>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <bdi className="font-semibold tabular-nums">
                    {formatExactMinorAmount(transfer.amountMinor, transfer.currency)} {moneyDisplayLabel(transfer.currency, locale)}
                  </bdi>
                  {transfer.reversed ? <span className="text-muted-foreground">{t("BankTransferReversed")}</span>
                    : canManageFinance && (
                      <Button type="button" size="sm" variant="outline" onClick={() => setReversing(transfer)}>
                        {t("BankTransferReverse")}
                      </Button>
                    )}
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-muted-foreground">{t("BankTransferNone")}</p>}
      {(cursors.length > 0 || nextCursor) && (
        <div className="flex flex-wrap gap-2">
          {cursors.length > 0 && (
            <Button type="button" size="sm" variant="outline" onClick={() => setCursors(current => current.slice(0, -1))}>
              {t("BankTransferNewer")}
            </Button>
          )}
          {nextCursor && (
            <Button type="button" size="sm" variant="outline" onClick={() => setCursors(current => [...current, nextCursor])}>
              {t("BankTransferOlder")}
            </Button>
          )}
        </div>
      )}
      {canManageFinance && reversing && <ReverseTransferDialog orgId={orgId} transfer={reversing}
        key={reversing.eventId} close={() => setReversing(null)} />}
    </section>
  );
}
