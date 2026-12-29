/** The window that corrects one cost: money came back, a part is no longer useful, or the term changed. Any of the three together. */
import { useId, useMemo, useState } from "react";
import { useMutation, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { counted } from "@/components/dashboard/showroom/wording";
import { ChoiceField, NoteField, SelectField, TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { CommandIdentity } from "@/hooks/useCommandIdentity";
import { dateInputToUtcMs, todayDateInput } from "@/lib/dateInput";
import { getLocalizedErrorMessage, isConvexError } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import { answerOf } from "../page/answers";
import { DateField, Refusal } from "../page/DateField";
import { minorMoney } from "../page/minorMoney";
import { MinorAmount } from "../page/MoneyLine";
import type { Said } from "../page/said";
import {
  errorsOf, figuresOf, hasDay, hasMoved, METHODS, needsBank, NEW_DRAFT, roleChanged, type ChangeDraft, type Draft, type Part, type Sent,
} from "./correction";
import { apart, nameOf, rowNow } from "./prepaidView";
import { SentCorrection, type SentState } from "./SentCorrection";
import type { PrepaidReads, Schedule } from "./usePrepaidReads";

type Answers = {
  mostTax: FunctionReturnType<typeof api.prepaidExpenses.getRemainingRefundableTaxMinor>;
  banks: FunctionReturnType<typeof api.prepaidExpenses.listRefundBankOptions>;
};
const PARTS: readonly (readonly [Part, string])[] = [["refund", "AheadFixBack"], ["writeOff", "AheadFixUseless"], ["term", "AheadFixTerm"]];

/** What happened, in any combination. Said to be invalid when none is chosen, so the keyboard reaches it. */
function WhatHappened({ said, chosen, error, onToggle }: Readonly<{
  said: Said;
  chosen: readonly Part[];
  error: string | undefined;
  onToggle: (part: Part) => void;
}>) {
  const { t } = said;
  const id = useId();
  return (
    <fieldset aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`} className="min-w-0 sm:col-span-full">
      <legend className="mb-1.5 font-bold">{t("AheadFixWhat")}</legend>
      <div className="flex flex-wrap gap-2">
        {PARTS.map(([part, words]) => (
          <label
            key={part}
            className="flex min-h-11 cursor-pointer items-center justify-center rounded-xl border border-input px-4 py-2 text-center font-semibold transition-colors hover:border-foreground has-checked:border-foreground has-checked:bg-foreground has-checked:text-(--show-page) has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-(--show-accent-text)"
          >
            <input type="checkbox" checked={chosen.includes(part)} onChange={() => onToggle(part)} className="sr-only" {...(error ? { "aria-invalid": true } : {})} />
            {t(words)}
          </label>
        ))}
      </div>
      <p id={`${id}-hint`} className="mt-1 text-[0.9375rem] text-muted-foreground">{t("AheadFixWhatHint")}</p>
      {error && <p id={`${id}-error`} role="alert" className="mt-1 text-[0.9375rem] font-bold text-(--show-accent-text)">{error}</p>}
    </fieldset>
  );
}

/** Why there is no form: the costs are not read, or this one cannot be corrected any more. */
function whyNoForm({ schedules }: PrepaidReads, now: Schedule | null | undefined): string {
  if (now === undefined) return schedules.state === "failed" ? "AheadUnread" : "AheadReading";
  if (now === null) return "AheadWhy_not_found";
  if (now.status === "ACTIVE") return "AheadUncheckedNote";
  return now.status === "CANCELLED" ? "AheadIsStopped" : "AheadIsFinished";
}

export function CorrectCost({ orgId, said, reads, row: opened, isOwner, draft, onDraft, command, onClose }: Readonly<{
  orgId: Id<"organizations">;
  said: Said;
  reads: PrepaidReads;
  row: Schedule;
  /** The owner's write-off is recorded at once; anyone else's waits for a decision. */
  isOwner: boolean;
  draft: Draft;
  /** Also after the window is gone: a late answer still finds what is written then. */
  onDraft: ChangeDraft;
  command: CommandIdentity;
  onClose: () => void;
}>) {
  const { t } = said;
  const correct = useMutation(api.prepaidExpenses.correctSchedule);
  const [today] = useState(todayDateInput);
  const [tried, setTried] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const now = rowNow(reads, opened._id);
  // The row the form was opened on. It changes only together with a line that says so, never under someone who is typing.
  const [taken, setTaken] = useState<Schedule | null>(null);
  const row = taken ?? now ?? opened;
  const scheduleId = opened._id;
  // What this very window waits for. One that was opened later only knows that the correction is under way.
  const [sending, setSending] = useState<"first" | "again" | null>(null);
  // The first try keeps showing the form it was written in, until no clear answer comes.
  const sent = sending === "first" ? null : draft.sent;
  // A form starts from the cost as it is now, also when it follows what was sent. Until that is read, there is none.
  if (sent && taken) setTaken(null);
  if (!sent && !taken && now?.status === "ACTIVE" && now.correctionAllowed) setTaken(now);
  // One key for each cost, kept until a correction of it is recorded or a new one is started.
  const intent = `prepaid-correct:${scheduleId}`;
  const has = (part: Part) => draft.parts.includes(part);
  const asksTax = taken !== null && !sent && has("refund");
  const asksBank = taken !== null && !sent && needsBank(draft);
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
  const change = (part: Partial<Draft>) => onDraft((now) => ({ ...now, ...part }));
  const toggle = (part: Part) => change({ parts: has(part) ? draft.parts.filter((one) => one !== part) : [...draft.parts, part] });

  function bankHint() {
    if (banks.state === "loading") return t("AheadFixBanksReading");
    if (banks.state === "failed") return t("AheadFixBanksUnread");
    if (banks.state !== "ready") return undefined;
    if (banks.data.truncated) return t("AheadFixManyBanks");
    return choices.length === 0 ? t("AheadFixNoBank") : undefined;
  }

  function hold(why: string): boolean {
    setRefusal(why);
    return false;
  }

  /** Sends exactly this. The page keeps it from before the send, so that no other correction of this cost goes out while its answer is awaited. */
  async function record(correction: Sent, again: boolean): Promise<boolean> {
    const { args } = correction;
    // Only while the page still holds this very correction.
    const settle = (next: (now: Draft) => Draft) => onDraft((now) => (now.sent?.args.idempotencyKey === args.idempotencyKey ? next(now) : now));
    setSending(again ? "again" : "first");
    change({ refusal: null, sent: { ...correction, underWay: true } });
    let status: "APPLIED" | "PENDING";
    try {
      const done = await correct({
        orgId: args.orgId,
        scheduleId: args.scheduleId,
        refundMinor: args.refundMinor,
        refundTaxMinor: args.refundTaxMinor,
        refundPaymentMethod: args.refundPaymentMethod,
        refundBankAccountId: args.refundBankAccountId,
        reference: args.reference,
        writeOffMinor: args.writeOffMinor,
        newTermMonths: args.newTermMonths,
        reason: args.reason,
        accountingDate: args.accountingDate,
        idempotencyKey: args.idempotencyKey,
      });
      status = done.status;
    } catch (failure) {
      // Only the server's own refusal of a first try says that nothing was recorded.
      const refused = !again && isConvexError(failure);
      settle((now) => ({
        ...now,
        refusal: again || refused ? getLocalizedErrorMessage(failure, t) : null,
        sent: refused ? null : { ...correction, underWay: false },
      }));
      setSending(null);
      return false;
    }
    command.retire(intent);
    settle(() => NEW_DRAFT);
    toast.success(t(status === "PENDING" ? "AheadFixSent" : "AheadFixDone"));
    return true;
  }

  async function send(): Promise<boolean> {
    setRefusal(null);
    // The change since may be this correction itself: only the server knows, by its key.
    if (sent) return record(sent, true);
    change({ refusal: null });
    setTried(true);
    if (now === null || (now && (now.status !== "ACTIVE" || !now.correctionAllowed))) return hold(t("AheadFixMoved"));
    if (now === undefined) return hold(t("AheadFixUnread"));
    if (hasMoved(row, now)) {
      if (now.remainingMinor === null) return hold(t("AheadFixUnread"));
      setTaken(now);
      return hold(interpolate(t("AheadFixChanged"), {
        amount: minorMoney(said, { minor: now.remainingMinor, currency: now.currency }),
        done: now.monthsRecognized,
        term: now.termMonths,
      }));
    }
    if (Object.keys(errors).length > 0) return false;
    const refundMinor = figures.refund ?? 0;
    const refunds = refundMinor > 0;
    return record({
      args: {
        orgId,
        scheduleId,
        refundMinor,
        refundTaxMinor: refunds ? (figures.tax ?? 0) : undefined,
        refundPaymentMethod: refunds ? (draft.method ?? undefined) : undefined,
        refundBankAccountId: asksBank ? bank?._id : undefined,
        reference: refunds ? draft.reference.trim() || undefined : undefined,
        writeOffMinor: figures.writeOff ?? 0,
        newTermMonths: figures.months ?? undefined,
        reason: draft.reason.trim(),
        accountingDate: hasDay(draft) && draft.day && draft.day !== today ? dateInputToUtcMs(draft.day) : undefined,
        idempotencyKey: command.for(intent),
      },
      currency: row.currency,
      bank: asksBank ? bank?.name : undefined,
      asOwner: isOwner,
      underWay: true,
    }, false);
  }

  function startNew() {
    command.retire(intent);
    onDraft(() => NEW_DRAFT);
    setTried(false);
    setRefusal(null);
  }

  const title = interpolate(t("AheadFixTitle"), { name: apart(nameOf(said, row)) });
  if (sent) {
    let state: SentState = "unanswered";
    // While this window sends it again, its own button says so.
    if (sent.underWay && !sending) state = "underWay";
    else if (!sent.underWay && roleChanged(sent, isOwner)) state = "roleChanged";
    return (
      <WorkDialog title={title} onClose={onClose} {...(state === "unanswered" ? { ok: t("AheadSentAgain"), onSubmit: send } : {})}>
        <SentCorrection sent={sent} state={state} said={said} onNew={startNew} />
        <Refusal>{draft.refusal}</Refusal>
      </WorkDialog>
    );
  }
  if (!taken) {
    return (
      <WorkDialog title={title} onClose={onClose}>
        <p role="status" className="sm:col-span-full">{t(whyNoForm(reads, now))}</p>
        <Refusal>{draft.refusal}</Refusal>
      </WorkDialog>
    );
  }

  return (
    <WorkDialog
      title={title}
      about={
        <p className="font-semibold">
          {row.remainingMinor !== null && (
            <><MinorAmount amount={{ minor: row.remainingMinor, currency: row.currency }} said={said} /> {t("AheadLeftSmall")}{" · "}</>
          )}
          {counted(said, "AheadMonths", row.termMonths, { done: row.monthsRecognized })}
        </p>
      }
      ok={t(waits ? "AheadFixAsk" : "AheadFixDo")}
      onSubmit={send}
      onClose={onClose}
    >
      <WhatHappened said={said} chosen={draft.parts} error={error.parts} onToggle={toggle} />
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
      <Refusal>{refusal ?? draft.refusal}</Refusal>
    </WorkDialog>
  );
}
