"use client";

import { useId, useState, type FormEvent, type ReactElement, type ReactNode } from "react";
import Link from "next/link";
import { useMutation } from "convex/react";
import { ArrowDownUp, ArrowRightLeft, ChevronDown } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "@/components/ui/sonner";
import { useCommandIdentity } from "@/hooks/useCommandIdentity";
import { economicDateInputToMs, economicTodayDateInput } from "@/lib/dateInput";
import { formatExactMinorAmount, moneyDisplayLabel } from "@/lib/moneyDisplay";
import { cn } from "@/lib/utils";
import { parseKnownCurrencyMinor } from "../setup/openingMoneyInput";
import type { BankAccountSummary } from "./types";

export type TransferAccount = Pick<BankAccountSummary, "_id" | "name" | "currency" | "isActive">;

/** Balances the caller already shows. They inform only: no transfer is refused because of one. */
export type TransferBalances = Readonly<{
  cash: readonly Readonly<{ currency: string; balanceMinor: number | null }>[];
  banks: ReadonlyMap<Id<"bankAccounts">, number>;
}>;

const CASH = "cash";
/** A control fills its field, so the caption above its text is part of the area to press. */
const control =
  "h-14 w-full rounded-2xl border-0 bg-transparent px-3.5 pb-1 pt-6 text-base shadow-none outline-none focus-visible:ring-0 sm:h-15 md:text-base dark:[color-scheme:dark]";
/** Browsers lay a date out left to right in Arabic too: this puts the date under its caption and the calendar at the far end. */
const dateControl =
  "block [&::-webkit-date-and-time-value]:text-start [&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:bottom-2.5 ltr:[&::-webkit-calendar-picker-indicator]:right-3 rtl:[&::-webkit-calendar-picker-indicator]:left-3 rtl:[&::-webkit-datetime-edit]:justify-end";
const historyLink =
  "inline-flex min-h-11 items-center justify-center rounded text-sm text-muted-foreground underline underline-offset-4";

function Field({ id, label, note, children }: { id: string; label: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="relative min-w-0 rounded-2xl border border-input bg-muted/60 has-aria-invalid:border-destructive has-focus-visible:outline-2 has-focus-visible:outline-ring">
      <div className="pointer-events-none absolute inset-x-3.5 top-2 flex items-baseline justify-between gap-2 text-xs leading-4 text-muted-foreground">
        <Label htmlFor={id} className="shrink-0 text-xs leading-4">{label}</Label>
        {note}
      </div>
      {children}
    </div>
  );
}

function AccountSelect({ label, accounts, value, change, balanceMinor, currency }: {
  label: string; accounts: TransferAccount[] | undefined; value: string; change: (value: string) => void;
  balanceMinor: number | null | undefined; currency: string;
}) {
  const id = useId();
  const { t, locale } = useLanguage();
  const balance = balanceMinor == null ? null : (
    <span id={id + "-balance"} className="flex min-w-0 gap-1">
      <span className="truncate">{t("BankTransferBalance")}</span>
      <bdi className="shrink-0 tabular-nums">
        <bdi dir="ltr">{formatExactMinorAmount(balanceMinor, currency, "fixed")}</bdi>{"\u00a0"}{moneyDisplayLabel(currency, locale)}
      </bdi>
    </span>
  );
  return (
    <Field id={id} label={label} note={balance}>
      <select id={id} aria-describedby={balance ? id + "-balance" : undefined} required value={value}
        onChange={event => change(event.target.value)}
        className={cn(control, "appearance-none truncate pe-9 font-medium [&>option]:bg-card [&>option]:text-card-foreground")}>
        <option value="">{t(accounts ? "BankTransferChooseAccount" : "Loading")}</option>
        <option value={CASH}>{t("DashboardCashOnHand")}</option>
        {accounts?.map(bank => <option key={bank._id} value={bank._id}>{bank.name} · {bank.currency}</option>)}
      </select>
      <ChevronDown aria-hidden className="pointer-events-none absolute bottom-3 end-3 size-4 text-muted-foreground" />
    </Field>
  );
}

/** The one form that records a transfer, opened by whatever `trigger` its caller supplies. */
export function RecordTransferDialog({ orgId, accounts, trigger, balances, historyHref, onOpenChange, className }: {
  orgId: Id<"organizations">;
  /** The active accounts; undefined while they load, null when they could not be read. */
  accounts: TransferAccount[] | null | undefined;
  trigger: ReactElement;
  balances?: TransferBalances;
  /** Where recorded transfers are listed, for a caller that does not list them itself. */
  historyHref?: string;
  onOpenChange?: (open: boolean) => void;
  className?: string;
}) {
  const { t, isRtl, locale } = useLanguage();
  const record = useMutation(api.bankTransfers.record);
  const command = useCommandIdentity();
  const field = useId();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [amount, setAmount] = useState("");
  /** Null until somebody picks a date: the field then follows the UTC day, which passes while the form stays mounted. */
  const [chosenDate, setChosenDate] = useState<string | null>(null);
  /**
   * Every transfer sent without a confirmed answer, the latest last. The date is part of the intent: a retry
   * after midnight must be the same command, not a second transfer.
   */
  const [unconfirmed, setUnconfirmed] = useState<readonly { details: string; date: string }[]>([]);
  const [reference, setReference] = useState("");
  const fromBank = accounts?.find(bank => bank._id === from);
  const toBank = accounts?.find(bank => bank._id === to);
  const fromBankAccountId = from === CASH ? null : fromBank?._id;
  const toBankAccountId = to === CASH ? null : toBank?._id;
  const currency = fromBank?.currency ?? toBank?.currency ?? "";
  const differentCurrencies = !!fromBank && !!toBank && fromBank.currency !== toBank.currency;
  const amountMinor = parseKnownCurrencyMinor(amount, currency);
  const today = economicTodayDateInput();
  const confirmation = reference.trim();
  const details = JSON.stringify([from, to, currency, amountMinor, confirmation]);
  const sentDates = unconfirmed.filter(sent => sent.details === details).map(sent => sent.date);
  const date = chosenDate ?? sentDates.at(-1) ?? today;
  /** Recording what is on screen would send the same command again, which posts nothing if the first one arrived. */
  const repeat = !busy && sentDates.includes(date);
  const selectedAccountingDate = economicDateInputToMs(date);
  const valid = fromBankAccountId !== undefined && toBankAccountId !== undefined && fromBankAccountId !== toBankAccountId &&
    !differentCurrencies && amountMinor !== null && amountMinor > 0 && Number.isSafeInteger(selectedAccountingDate) &&
    date <= today && !!confirmation;

  // The cash box may hold several currencies: until a bank settles which one is meant, only a single one can be named.
  const cashRows = balances?.cash.filter(row => !currency || row.currency === currency) ?? [];
  const cashRow = cashRows.length === 1 ? cashRows[0] : undefined;
  const balanceOf = (value: string, bank: TransferAccount | undefined) => value === CASH
    ? { balanceMinor: cashRow?.balanceMinor, currency: cashRow?.currency ?? "" }
    : { balanceMinor: bank && balances?.banks.get(bank._id), currency: bank?.currency ?? "" };

  function changeOpen(next: boolean) {
    setOpen(next);
    onOpenChange?.(next);
  }

  function swap() {
    setFrom(to);
    setTo(from);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const accountingDate = selectedAccountingDate;
    if (!valid || busy || typeof accountingDate !== "number") return;
    const intent = JSON.stringify([orgId, fromBankAccountId, toBankAccountId, currency, amountMinor, accountingDate, confirmation]);
    const idempotencyKey = command.for(intent);
    if (typeof idempotencyKey !== "string") return;
    const others = unconfirmed.filter(sent => sent.details !== details || sent.date !== date);
    setUnconfirmed([...others, { details, date }]);
    setBusy(true);
    try {
      await record({ orgId, fromBankAccountId, toBankAccountId, amountMinor, currency, accountingDate,
        reference: confirmation, idempotencyKey });
      command.retire(intent);
      setUnconfirmed(others);
      changeOpen(false);
      setFrom("");
      setTo("");
      setAmount("");
      setChosenDate(null);
      setReference("");
      toast.success(t("BankTransferRecorded"));
    } catch {
      toast.error(t("BankTransferRecordFailed"));
    } finally {
      setBusy(false);
    }
  }

  // Leaving while a transfer is being sent and recording it again elsewhere would make it a second command.
  const history = historyHref && (busy ? (
    <a role="link" aria-disabled="true" className={cn(historyLink, "opacity-50")}>{t("ShowViewTransfers")}</a>
  ) : (
    <Link prefetch={false} href={historyHref}
      className={cn(historyLink, "hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring")}>
      {t("ShowViewTransfers")}
    </Link>
  ));

  return (
    <Dialog open={open} onOpenChange={value => { if (!busy) changeOpen(value); }}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent dir={isRtl ? "rtl" : "ltr"} className={cn(
        "max-h-dvh w-[calc(100%-1rem)] max-w-[34rem] gap-2.5 overflow-y-auto rounded-3xl bg-card px-4 pb-4 pt-3 text-card-foreground [scrollbar-width:none] sm:gap-5 sm:rounded-3xl sm:p-6 [&::-webkit-scrollbar]:hidden",
        "[&>button]:end-2 [&>button]:top-1 sm:[&>button]:end-4 sm:[&>button]:top-4 [&>button]:grid [&>button]:size-11 [&>button]:place-items-center [&>button]:rounded-full",
        className,
      )}>
        <DialogHeader className="text-start">
          <DialogTitle className="pe-10 text-xl leading-7">{t("BankTransferRecord")}</DialogTitle>
          <DialogDescription className="max-sm:text-[0.8125rem] max-sm:leading-[1.125rem]">
            {/* Always present, so that the note is announced when it appears. */}
            <span role="status" className="text-foreground">{repeat && t("BankTransferRepeat")}</span>
            {!repeat && t("BankTransferEvidenceHelp")}
          </DialogDescription>
        </DialogHeader>
        {accounts === null || accounts?.length === 0 ? (
          <div className="space-y-1">
            <p role="status">{t(accounts ? "BankTransferNoAccounts" : "BankTransferAccountsUnavailable")}</p>
            {history}
          </div>
        ) : (
          <form className="space-y-1.5 sm:space-y-3" onSubmit={submit}>
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
              <AccountSelect label={t("BankTransferFrom")} accounts={accounts} value={from} change={setFrom}
                {...balanceOf(from, fromBank)} />
              <button type="button" aria-label={t("BankTransferSwap")} onClick={swap}
                className="row-span-2 grid size-11 place-items-center rounded-full border border-input text-primary transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring sm:row-span-1">
                <ArrowDownUp aria-hidden className="size-5 sm:hidden" />
                <ArrowRightLeft aria-hidden className="size-5 max-sm:hidden rtl:-scale-x-100" />
              </button>
              <AccountSelect label={t("BankTransferTo")} accounts={accounts} value={to} change={setTo}
                {...balanceOf(to, toBank)} />
            </div>
            {differentCurrencies && <p className="text-sm text-destructive max-sm:text-[0.8125rem]" role="alert">{t("BankTransferCurrencyMismatch")}</p>}
            <Field id={field + "-amount"} label={t("Amount")}>
              <Input id={field + "-amount"} inputMode="decimal" autoComplete="off" dir="ltr" value={amount}
                onChange={event => setAmount(event.target.value)} placeholder={currency ? formatExactMinorAmount(0, currency, "fixed") : "0"}
                aria-describedby={currency ? field + "-currency" : undefined}
                aria-invalid={!!currency && amount.length > 0 && amountMinor === null} required
                className={cn(control, "h-16 pe-16 sm:h-18 text-3xl font-semibold tabular-nums placeholder:font-normal placeholder:text-muted-foreground/60 md:text-3xl rtl:pe-3.5 rtl:ps-16 rtl:text-right")} />
              <span id={field + "-currency"} className="pointer-events-none absolute bottom-3 end-3.5 text-base text-muted-foreground">
                {currency && moneyDisplayLabel(currency, locale)}
              </span>
            </Field>
            <div className="grid gap-1.5 sm:grid-cols-2 sm:gap-3">
              <Field id={field + "-date"} label={t("BankTransferDate")}>
                <Input id={field + "-date"} type="date" max={today} value={date}
                  onChange={event => setChosenDate(event.target.value)} required
                  className={cn(control, dateControl)} />
              </Field>
              <Field id={field + "-reference"} label={t("BankTransferReference")}>
                <Input id={field + "-reference"} value={reference} onChange={event => setReference(event.target.value)}
                  maxLength={160} required className={control} />
              </Field>
            </div>
            <div className="flex flex-col gap-x-3 pt-1 has-[a]:max-sm:-mb-3 sm:flex-row-reverse sm:items-center sm:justify-between">
              <div className="flex gap-2">
                <Button type="button" variant="outline" className="h-11 rounded-full bg-transparent px-5 text-base shadow-none" disabled={busy}
                  onClick={() => changeOpen(false)}>{t("Cancel")}</Button>
                <Button type="submit" className="h-11 flex-1 rounded-full px-6 text-base" disabled={!valid || busy}>
                  {t("BankTransferRecord")}
                </Button>
              </div>
              {history}
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
