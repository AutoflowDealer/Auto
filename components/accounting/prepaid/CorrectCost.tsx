/** The window that corrects one cost: money came back, a part is no longer useful, or the term changed. Any of the three together. */
import { useMemo, useState } from "react";
import { useMutation, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { outlineButton } from "@/components/page-kit/styles";
import { ChoiceField, NoteField, SelectField, TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { CommandIdentity } from "@/hooks/useCommandIdentity";
import { dateInputToUtcMs, todayDateInput } from "@/lib/dateInput";
import { getErrorMessage, getLocalizedErrorMessage, isConvexError } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { answerOf } from "../page/answers";
import { DateField, Refusal } from "../page/DateField";
import { minorMoney } from "../page/minorMoney";
import type { Said } from "../page/said";
import { errorsOf, figuresOf, hasDay, METHODS, needsBank, type Draft, type Part } from "./correction";
import { apart, nameOf, rowNow } from "./prepaidView";
import type { PrepaidReads, Schedule } from "./usePrepaidReads";

type Answers = {
  mostTax: FunctionReturnType<typeof api.prepaidExpenses.getRemainingRefundableTaxMinor>;
  banks: FunctionReturnType<typeof api.prepaidExpenses.listRefundBankOptions>;
};
const PARTS: readonly (readonly [Part, string])[] = [["refund", "AheadFixBack"], ["writeOff", "AheadFixUseless"], ["term", "AheadFixTerm"]];
/** convex/utils/idempotency.ts: the key was already used for a correction that says something else. */
const isUsed = (error: unknown) => getErrorMessage(error).startsWith("Idempotency key reused");

export function CorrectCost({ orgId, said, reads, row: opened, isOwner, draft, onDraft, command, onClose }: Readonly<{
  orgId: Id<"organizations">;
  said: Said;
  reads: PrepaidReads;
  row: Schedule;
  /** The owner's write-off is recorded at once; anyone else's waits for a decision. */
  isOwner: boolean;
  draft: Draft;
  /** Null once it was sent. */
  onDraft: (draft: Draft | null) => void;
  command: CommandIdentity;
  onClose: () => void;
}>) {
  const { t } = said;
  const correct = useMutation(api.prepaidExpenses.correctSchedule);
  const [today] = useState(todayDateInput);
  const [tried, setTried] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const now = rowNow(reads, opened._id);
  const row = now ?? opened;
  const scheduleId = opened._id;
  const has = (part: Part) => draft.parts.includes(part);
  const asksTax = has("refund");
  const asksBank = needsBank(draft);
  const queries = useMemo((): RequestForQueries => ({
    ...(asksTax ? { mostTax: { query: api.prepaidExpenses.getRemainingRefundableTaxMinor, args: { orgId, scheduleId } } } : {}),
    ...(asksBank ? { banks: { query: api.prepaidExpenses.listRefundBankOptions, args: { orgId, scheduleId } } } : {}),
  }), [asksTax, asksBank, orgId, scheduleId]);
  const answers = useQueries(queries);
  const tax = answerOf<Answers, "mostTax">(answers, "mostTax", asksTax);
  const banks = answerOf<Answers, "banks">(answers, "banks", asksBank);
  const mostTax = tax.state === "ready" ? tax.data : null;
  // A list that was cut short could hide the right account, so none is chosen from it.
  const choices = banks.state === "ready" && !banks.data.truncated ? banks.data.banks : [];
  const bank = choices.find(({ _id }) => _id === draft.bank);

  const figures = figuresOf(draft, row.currency);
  const waits = has("writeOff") && !isOwner;
  const errors = errorsOf(said, draft, { row, mostTax, today, bankChosen: Boolean(bank) });
  const error = tried ? errors : {};
  const change = (part: Partial<Draft>) => onDraft({ ...draft, ...part });
  const toggle = (part: Part) => change({ parts: has(part) ? draft.parts.filter((one) => one !== part) : [...draft.parts, part] });

  function bankHint() {
    if (banks.state === "loading") return t("AheadFixBanksReading");
    if (banks.state === "failed") return t("AheadFixBanksUnread");
    if (banks.state !== "ready") return undefined;
    if (banks.data.truncated) return t("AheadFixManyBanks");
    return choices.length === 0 ? t("AheadFixNoBank") : undefined;
  }

  async function send(): Promise<boolean> {
    setTried(true);
    setRefusal(null);
    if (Object.keys(errors).length > 0) return false;
    // After a try without a clear answer the change may be this correction itself: the server knows, by its key.
    if (!draft.unclear && (now === null || row.status !== "ACTIVE" || !row.correctionAllowed)) {
      setRefusal(t("AheadFixMoved"));
      return false;
    }
    const refundMinor = figures.refund ?? 0;
    const writeOffMinor = figures.writeOff ?? 0;
    const refunds = refundMinor > 0;
    // One key for each cost, kept until a correction of it is recorded, whatever is changed in the window meanwhile.
    const intent = `prepaid-correct:${scheduleId}`;
    const idempotencyKey = command.for(intent);
    if (typeof idempotencyKey !== "string") return false;
    let status: "APPLIED" | "PENDING";
    try {
      const done = await correct({
        orgId,
        scheduleId,
        refundMinor,
        refundTaxMinor: refunds ? (figures.tax ?? 0) : undefined,
        refundPaymentMethod: refunds ? (draft.method ?? undefined) : undefined,
        refundBankAccountId: asksBank ? bank?._id : undefined,
        reference: refunds ? draft.reference.trim() || undefined : undefined,
        writeOffMinor,
        newTermMonths: figures.months ?? undefined,
        reason: draft.reason.trim(),
        accountingDate: hasDay(draft) && draft.day && draft.day !== today ? dateInputToUtcMs(draft.day) : undefined,
        idempotencyKey,
      });
      status = done.status;
    } catch (failure) {
      if (isUsed(failure)) {
        command.retire(intent);
        change({ unclear: false });
        setRefusal(t("AheadFixUsed"));
        return false;
      }
      // Only the server's own refusal says that nothing was recorded.
      if (!isConvexError(failure)) change({ unclear: true });
      setRefusal(getLocalizedErrorMessage(failure, t));
      return false;
    }
    command.retire(intent);
    onDraft(null);
    toast.success(t(status === "PENDING" ? "AheadFixSent" : "AheadFixDone"));
    return true;
  }

  return (
    <WorkDialog
      title={interpolate(t("AheadFixTitle"), { name: apart(nameOf(said, row)) })}
      ok={t(waits ? "AheadFixAsk" : "AheadFixDo")}
      onSubmit={send}
      onClose={onClose}
    >
      <div role="group" aria-label={t("AheadFixWhat")} className="sm:col-span-full">
        <p className="mb-1.5 font-bold">{t("AheadFixWhat")}</p>
        <div className="flex flex-wrap gap-2">
          {PARTS.map(([part, words]) => (
            <button
              key={part}
              type="button"
              aria-pressed={has(part)}
              onClick={() => toggle(part)}
              className={cn(outlineButton, "rounded-xl px-4 aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-(--show-page)")}
            >
              {t(words)}
            </button>
          ))}
        </div>
        <p className="mt-1 text-[0.9375rem] text-muted-foreground">{t("AheadFixWhatHint")}</p>
        {error.parts && <p role="alert" className="mt-1 text-[0.9375rem] font-bold text-(--show-accent-text)">{error.parts}</p>}
      </div>
      {has("refund") && (
        <>
          <TextField inputMode="decimal" label={t("AheadFixHowMuch")} hint={t("AheadFixHowMuchHint")} error={error.refund} value={draft.refund} onChange={(refund) => change({ refund })} />
          <TextField
            optional
            inputMode="decimal"
            label={t("AheadFixTax")}
            hint={mostTax === null ? t("AheadFixTaxOnTop") : interpolate(t("AheadFixTaxHint"), { amount: minorMoney(said, { minor: mostTax, currency: row.currency }) })}
            error={error.tax}
            value={draft.tax}
            onChange={(typed) => change({ tax: typed })}
          />
          <ChoiceField
            wide
            label={t("AheadFixWhere")}
            value={draft.method}
            // Another way of paying is another account.
            onChange={(method) => change({ method, bank: "" })}
            options={METHODS.map((method) => [method, t(`PaymentMethod_${method}`)] as const)}
            error={error.method}
          />
          {asksBank && (
            <SelectField
              label={t("AheadFixBank")}
              hint={bankHint()}
              error={error.bank}
              value={bank ? draft.bank : ""}
              onChange={(chosen) => change({ bank: chosen })}
              options={[["", t("AheadFixPickBank")], ...choices.map(({ _id, name }) => [_id, name] as const)]}
            />
          )}
          <TextField optional label={t("AheadFixReference")} error={error.reference} value={draft.reference} onChange={(reference) => change({ reference })} />
        </>
      )}
      {has("writeOff") && (
        <TextField inputMode="decimal" label={t("AheadFixWriteOff")} hint={t("AheadFixWriteOffHint")} error={error.writeOff} value={draft.writeOff} onChange={(writeOff) => change({ writeOff })} />
      )}
      {has("term") && (
        <TextField
          inputMode="numeric"
          label={t("AheadFixMonths")}
          hint={interpolate(t("AheadFixMonthsHint"), { term: row.termMonths, done: row.monthsRecognized })}
          error={error.months}
          value={draft.months}
          onChange={(months) => change({ months })}
        />
      )}
      {hasDay(draft) && (
        <DateField label={t("AheadFixWhen")} hint={t("AheadFixWhenHint")} error={error.day} max={today} value={draft.day ?? today} onChange={(day) => change({ day: day === today ? null : day })} />
      )}
      <NoteField label={t("AheadFixWhy")} error={error.reason} value={draft.reason} onChange={(reason) => change({ reason })} />
      {waits && <p className="font-semibold text-(--show-amber-text) sm:col-span-full">{t("AheadFixApproval")}</p>}
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}
