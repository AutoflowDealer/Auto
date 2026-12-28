"use client";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useMutation, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { outlineButton } from "@/components/page-kit/styles";
import { ChoiceField, SelectField, TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { formatMinorAsMajor } from "@/lib/financeFeeTemplateForm";
import { interpolate } from "@/lib/i18n/interpolate";
import { moneyDisplayScale, parseTypedAmount } from "@/lib/moneyDisplay";
import { calendarDateInTimeZone } from "@/lib/orgBusinessDay";
import { Lines, Problem } from "./ArrivalDialog";
import { refusalText } from "./orderRefusals";
import type { Cost } from "./orderRows";
import { collectStop, type Live } from "./orderStop";
import { dayText, minorText, supplierText, type Said } from "./orderWords";
import type { RetryKeys } from "./useRetryKeys";

type Banks = FunctionReturnType<typeof api.supplierCostRecoveries.listReceiptBankOptions>;
/** Cash or a transfer: the server takes a supplier's money back no other way. */
const WAYS = ["CASH", "BANK_TRANSFER"] as const;
type Way = (typeof WAYS)[number];
type Wrong = Readonly<{ at: "amount" | "way" | "bank" | "day" | "all"; text: string }>;

/** Why no bank account can be chosen, or null when one can. */
function bankTrouble(banks: Banks | Error | undefined): string | null {
  if (banks === undefined) return "OrdBackBankWait";
  if (banks instanceof Error) return "OrdBankFailed";
  if (banks.truncated) return "ReceiptTooManyBanks";
  return banks.banks.length === 0 ? "ReceiptNoBank" : null;
}

const twoDigits = (part: number) => String(part).padStart(2, "0");
function todayIn(timeZone: string, now: number): string {
  const { year, month, day } = calendarDateInTimeZone(timeZone, now);
  return `${year}-${twoDigits(month)}-${twoDigits(day)}`;
}

/** Records money a supplier gave back for a cost we paid: written, read over, then sent. */
export function CostBackDialog({ orgId, opened, live, said, retries, onClose }: Readonly<{
  orgId: Id<"organizations">;
  /** The cost as it was when the button was pressed. */
  opened: Cost;
  live: Live<Cost>;
  said: Said;
  retries: RetryKeys;
  onClose: () => void;
}>) {
  const { t, now, timeZone } = said;
  const { currency, _id: recoveryId } = opened;
  const scale = moneyDisplayScale(currency);
  const today = todayIn(timeZone, now);
  const recordReceipt = useMutation(api.supplierCostRecoveries.recordReceipt);
  const [amount, setAmount] = useState(() => formatMinorAsMajor(opened.remainingMinor, scale));
  // Nothing is chosen for anyone: the way decides which account the money is counted in.
  const [way, setWay] = useState<Way | null>(null);
  const [bankId, setBankId] = useState("");
  const [day, setDay] = useState(today);
  const [reference, setReference] = useState("");
  const [seenLeft, setSeenLeft] = useState(opened.remainingMinor);
  const [isRead, setIsRead] = useState(false);
  const [wrong, setWrong] = useState<Wrong | null>(null);
  const [sending, setSending] = useState(false);
  const summary = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (isRead) summary.current?.focus();
  }, [isRead]);

  const asksBanks = live.may && way === "BANK_TRANSFER";
  const queries = useMemo(
    (): RequestForQueries =>
      asksBanks ? { banks: { query: api.supplierCostRecoveries.listReceiptBankOptions, args: { orgId, recoveryId } } } : {},
    [asksBanks, orgId, recoveryId],
  );
  const banks: Banks | Error | undefined = useQueries(queries).banks;
  const trouble = way === "BANK_TRANSFER" ? bankTrouble(banks) : null;
  const choices = banks && !(banks instanceof Error) ? banks.banks : [];
  const bank = choices.find(({ _id }) => _id === bankId);

  // Our own receipt can reach the list before the server's answer does: that is not a colleague's.
  const stop = sending ? null : collectStop(live);
  const cost = live.line ?? opened;
  const errorAt = (at: Wrong["at"]) => (wrong?.at === at ? wrong.text : undefined);
  const { minor, tooPrecise } = parseTypedAmount(amount, scale);

  /** The first thing that keeps this from being sent, by the freshest amount left. */
  function firstWrong(): Wrong | null {
    const left = minorText(said, cost.remainingMinor, currency);
    if (cost.remainingMinor !== seenLeft) {
      setSeenLeft(cost.remainingMinor);
      return { at: "amount", text: interpolate(t("OrdBackMoved"), { amount: left }) };
    }
    if (tooPrecise) return { at: "amount", text: interpolate(t("OrdBackFine"), { n: scale }) };
    if (minor === null || minor <= 0 || minor > cost.remainingMinor) return { at: "amount", text: interpolate(t("OrdBackBad"), { amount: left }) };
    if (!way) return { at: "way", text: t("OrdBackHowPick") };
    if (way === "BANK_TRANSFER" && !bank) return { at: "bank", text: t(trouble ?? "OrdBackBankPick") };
    if (!day || day > today) return { at: "day", text: t("OrdBackWhenBad") };
    return null;
  }

  async function submit(): Promise<boolean> {
    const found = firstWrong();
    setWrong(found);
    if (found || minor === null || !way) {
      setIsRead(false);
      return false;
    }
    if (!isRead) {
      setIsRead(true);
      return false;
    }
    setSending(true);
    // What is left names the receipt too: when an answer was lost but the money was counted, less is left, and
    // what is written next is another receipt.
    const command = `${recoveryId}:${cost.remainingMinor}`;
    try {
      await recordReceipt({
        orgId,
        recoveryId,
        amountMinor: minor,
        method: way,
        bankAccountId: way === "BANK_TRANSFER" ? bank?._id : undefined,
        receivedDate: retries.momentFor(command, day),
        reference: reference.trim() || undefined,
        idempotencyKey: `supplier-cost-receipt:${retries.sentFor(command).key}`,
      });
      retries.forget(command);
      toast.success(t("OrdBackDone"));
      return true;
    } catch (error) {
      setWrong({ at: "all", text: refusalText(error, t) });
      setSending(false);
      return false;
    }
  }

  const supplier = supplierText(cost, said);
  const review = [
    [t("OrdFactSupplier"), supplier],
    [t("OrdBackAmount"), minorText(said, minor, currency)],
    [t("OrdBackHow"), way && t(`PaymentMethod_${way}`)],
    [t("OrdBackBank"), way === "BANK_TRANSFER" ? bank?.name : null],
    [t("OrdBackWhen"), day && dayText(said, Date.parse(`${day}T12:00:00Z`))],
    [t("OrdBackRef"), reference.trim()],
  ] as const;
  const about = [
    [t("OrdCosts"), cost.expenseTitle?.trim() || t("OrdCostNoName")],
    [t("OrdCar"), cost.vehicleLabel],
    [t("OrdCostLeft"), minorText(said, sending ? seenLeft : cost.remainingMinor, currency)],
  ] as const;

  return (
    <WorkDialog
      title={interpolate(t("OrdBackTitle"), { supplier })}
      about={<Lines lines={about} />}
      ok={t(isRead ? "OrdBackOk" : "OrdBackReview")}
      onSubmit={stop ? undefined : submit}
      onClose={onClose}
    >
      {stop && <p role="status" className="font-bold">{t(stop)}</p>}
      {!stop && isRead && (
        <div className="grid min-w-0 gap-3 sm:col-span-full">
          <h3 ref={summary} tabIndex={-1} className="font-extrabold outline-none">{t("OrdBackReview")}</h3>
          <Lines lines={review} />
          <button type="button" onClick={() => setIsRead(false)} className={outlineButton}>{t("OrdBackEdit")}</button>
        </div>
      )}
      {!stop && !isRead && (
        <>
          <TextField label={t("OrdBackAmount")} inputMode="decimal" hint={t("OrdBackPart")} value={amount} onChange={setAmount} error={errorAt("amount")} />
          <DayField label={t("OrdBackWhen")} value={day} max={today} onChange={setDay} error={errorAt("day")} />
          <ChoiceField
            wide
            label={t("OrdBackHow")}
            value={way}
            onChange={(next) => {
              setWay(next);
              setBankId("");
            }}
            options={WAYS.map((one) => [one, t(`PaymentMethod_${one}`)] as const)}
            error={errorAt("way")}
          />
          {trouble && <p role="status" className="font-bold text-(--show-amber-text) sm:col-span-full">{t(trouble)}</p>}
          {way === "BANK_TRANSFER" && !trouble && (
            <SelectField
              wide
              label={t("OrdBackBank")}
              value={bankId}
              onChange={setBankId}
              options={[["", t("OrdBackBankPick")], ...choices.map((one) => [one._id, `${one.name} · ${one.currency}`] as const)]}
              error={errorAt("bank")}
            />
          )}
          <TextField wide optional label={t("OrdBackRef")} value={reference} onChange={setReference} />
        </>
      )}
      {!stop && wrong?.at === "all" && <Problem>{wrong.text}</Problem>}
    </WorkDialog>
  );
}

function DayField({ label, value, max, onChange, error }: Readonly<{
  label: string;
  value: string;
  max: string;
  onChange: (day: string) => void;
  error?: string;
}>) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className="mb-1.5 block font-bold">{label}</label>
      <Input
        id={id}
        type="date"
        required
        max={max}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className="h-auto min-h-11 rounded-xl px-3.5 py-2 text-base font-medium md:text-base dark:[color-scheme:dark]"
      />
      {error && <p id={`${id}-error`} role="alert" className="mt-1 text-[0.9375rem] font-bold text-(--show-accent-text)">{error}</p>}
    </div>
  );
}
