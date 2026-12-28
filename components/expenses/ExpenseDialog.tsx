"use client";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { useMutation } from "convex/react";
import { NON_PREPAID_EXPENSE_CATEGORIES, isNonPrepaidExpenseCategory } from "@autoflow/shared";
import { NoteField, SelectField, TextField, type Match } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useCommandIdentity } from "@/hooks/useCommandIdentity";
import { useMoneyDisplay } from "@/hooks/useMoneyDisplay";
import { isConvexError } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import { ExpenseAssistantNotice, focusAssistantNotice } from "./ExpenseAssistantNotice";
import { BearerField, CarField, DayField, MoreDetails, PayeeFields } from "./ExpenseFormFields";
import { ExpenseLists, type Banks, type Cars, type Offered, type Team } from "./ExpenseLists";
import { ExpensePaymentFields, PaidFromText, type OfferedBank } from "./ExpensePaymentFields";
import type { ExpenseDialogProps, ExpenseFormValues } from "./expense.schema";
import {
  MORE_FIELDS,
  amountInFull,
  amountScale,
  amountSoFar,
  carName,
  isTooFine,
  isoDay,
  openingDraft,
  readDraft,
  wasPaid,
  type ExpenseDraft,
  type ExpenseMistakes,
} from "./expenseForm";
import { expenseRefusal } from "./expenseRefusals";

/** One create-expense intent per dialog session. */
const CREATE_EXPENSE_INTENT = "create-expense";
/** What the short payment window shows. A mistake anywhere else opens the whole form. */
const PAYING_FIELDS: readonly string[] = ["source", "bank", "date"] satisfies readonly (keyof ExpenseMistakes)[];
/** A new answer to one question settles what was said about these. */
const SETTLES: Partial<Record<keyof ExpenseDraft, readonly (keyof ExpenseMistakes)[]>> = {
  source: ["source", "bank"],
  bankAccountId: ["bank"],
  date: ["date", "startDate"],
  several: ["months", "startDate"],
  costBearer: ["tax", "months", "startDate"],
};

/**
 * Records an expense, changes one, or records its payment. It exists only while it is open, so what is typed, the
 * retry key and an unanswered try all end with it: the next expense is a new command.
 */
export function ExpenseDialog({ open, ...rest }: ExpenseDialogProps) {
  const { activeOrgId } = useOrg();
  return open && activeOrgId ? <ExpenseWindow orgId={activeOrgId} {...rest} /> : null;
}

function ExpenseWindow({ orgId, onOpenChange, expense, assistantProposal, paying = false, movedSince }: Readonly<
  Omit<ExpenseDialogProps, "open"> & { orgId: Id<"organizations"> }
>) {
  const { t } = useLanguage();
  const money = useMoneyDisplay();
  const commandId = useCommandIdentity();
  const createExpense = useMutation(api.expenses.create);
  const updateExpense = useMutation(api.expenses.update);
  const [availableVehicles, setVehicles] = useState<Offered<Cars>>();
  // The cars as last read. What is known about the chosen one stays when a later read fails.
  const [lastCars, setLastCars] = useState<Cars>();
  const onCars = useCallback((cars: Offered<Cars>) => {
    setVehicles(cars);
    if (cars) setLastCars(cars);
  }, []);
  const [memberships, setMemberships] = useState<Offered<Team>>();
  const [chosenPayer, setChosenPayer] = useState<Person | null>(null);
  const [bankOptions, setBankOptions] = useState<Offered<Banks>>();

  const [draft, setDraft] = useState<ExpenseDraft>(() => openingDraft(expense, assistantProposal, paying));
  const [mistakes, setMistakes] = useState<ExpenseMistakes>({});
  const [short, setShort] = useState(paying);
  // Bumped when a mistake sits under "More details", which then has to be open.
  const [opened, setOpened] = useState(0);
  const [chosenCar, setChosenCar] = useState<Match | null>(() => carOf(expense, t("SpendForCar")));
  const [retried, setRetried] = useState<OfferedBank | null>(null);
  const uncertain = useRef<ExpenseFormValues | null>(null);
  const busy = useRef(false);

  const paid = Boolean(expense) && wasPaid(expense ?? {});
  const needsBank = draft.source !== null && draft.source !== "UNPAID" && draft.source !== "CASH";
  const offeredBank = bankOptions?.banks.find((bank) => bank._id === draft.bankAccountId);

  const people = peopleOf(memberships ?? [], [payerOf(expense), chosenPayer]);
  const selectedVehicle = (availableVehicles ?? lastCars)?.find((car) => car._id === draft.vehicleId);
  // The choice exists only for a supplier's car. An expense a supplier bears keeps showing it when its car is no
  // longer among the ones for sale.
  const showBearer =
    selectedVehicle?.sourceType === "SOURCED" ||
    draft.costBearer === "SUPPLIER" ||
    (expense?.costBearer === "SUPPLIER" && draft.vehicleId === expense.vehicleId);
  const supplierBears = showBearer && draft.costBearer === "SUPPLIER";

  function change(part: Partial<ExpenseDraft>) {
    setDraft((before) => ({ ...before, ...part }));
    if (part.payerId) setChosenPayer(people.find(([id]) => id === part.payerId) ?? null);
    const settled = (Object.keys(part) as (keyof ExpenseDraft)[]).flatMap((field) => SETTLES[field] ?? [field as keyof ExpenseMistakes]);
    setMistakes((before) => {
      const left = { ...before };
      for (const field of settled) delete left[field];
      return left;
    });
  }
  function show(found: ExpenseMistakes) {
    setMistakes(found);
    if (Object.keys(found).some((field) => !PAYING_FIELDS.includes(field))) setShort(false);
    if (MORE_FIELDS.some((field) => found[field])) setOpened((count) => count + 1);
    return false;
  }
  const says = (field: keyof ExpenseMistakes) => {
    const word = mistakes[field];
    return word && t(word);
  };

  async function save(): Promise<boolean> {
    if (busy.current) return false;
    const read = readDraft(draft, { currency: money.code, stored: expense, supplierBears });
    if ("mistakes" in read) return show(read.mistakes);
    const { values } = read;
    // The first try may have been recorded. Only the same details under the same key cannot count twice.
    if (uncertain.current && JSON.stringify(values) !== JSON.stringify(uncertain.current)) {
      toast.error(t("SpendRetrySame"));
      return false;
    }
    const bankPayment = values.status === "PAID" && values.paymentMethod !== "CASH";
    // Also when it goes back to not paid: its bank is then left out as well.
    const unchangedPaidExpense =
      paid &&
      values.paymentMethod === (expense?.paymentMethod ?? "CASH") &&
      (values.bankAccountId ?? "") === (expense?.bankAccountId ?? "");
    const canUseBank = Boolean(offeredBank) && bankOptions?.truncated !== true;
    if (bankPayment && !unchangedPaidExpense && !uncertain.current && !canUseBank) return show({ bank: "SpendNeedBank" });
    const moved = movedSince?.();
    if (moved) {
      toast.error(t(moved));
      return false;
    }
    return send(values, bankPayment, unchangedPaidExpense);
  }

  async function send(values: ExpenseFormValues, bankPayment: boolean, unchangedPaidExpense: boolean): Promise<boolean> {
    busy.current = true;
    try {
      const parsedDate = new Date(values.date).getTime();
      const parsedVehicleId = values.vehicleId === "none" ? undefined : (values.vehicleId as Id<"vehicles">);
      const parsedPayerId = values.payerId === "none" ? undefined : (values.payerId as Id<"users">);
      const payeeSupplierId = supplierBears && values.vendorSupplierId ? (values.vendorSupplierId as Id<"suppliers">) : undefined;
      // null tells the server to clear a stored day; undefined leaves it alone.
      const parsedStartDate = values.isPrepaid ? timeOrCleared(values.amortizationStartDate) : undefined;

      if (expense) {
        const bankOrCleared = bankPayment ? (values.bankAccountId as Id<"bankAccounts">) : null;
        await updateExpense({
          orgId,
          expenseId: expense._id,
          title: values.title,
          amount: values.amount,
          // 0 must reach the server: leaving it out keeps the stored tax, which refuses a cost the supplier bears.
          taxAmount: values.taxAmount ?? 0,
          date: values.date === isoDay(expense.date) ? undefined : parsedDate,
          category: values.category,
          vehicleId: parsedVehicleId === expense.vehicleId ? undefined : (parsedVehicleId ?? null),
          status: values.status,
          vendor: values.vendor,
          vendorSupplierId: payeeSupplierId,
          // Written out, not `?? null`: the contract check reads the kind of value through a condition and not through `??`.
          payerId: parsedPayerId === undefined ? null : parsedPayerId,
          paymentMethod: values.status === "PAID" && !unchangedPaidExpense ? values.paymentMethod : undefined,
          bankAccountId: unchangedPaidExpense ? undefined : bankOrCleared,
          notes: values.notes,
          isPrepaid: values.isPrepaid ?? false,
          amortizationMonths: values.isPrepaid ? values.amortizationMonths : undefined,
          amortizationStartDate: parsedStartDate,
          // Sent only when it changes, so an ordinary edit of a paid expense is not refused for it.
          costBearer: values.costBearer === (expense.costBearer ?? "SHOWROOM") ? undefined : values.costBearer,
        });
        toast.success(t(paying ? "SpendDone_paid" : "SpendDone_edited"));
      } else {
        await createExpense({
          // The same key until the server answers: a second try of a lost answer is the same command.
          idempotencyKey: commandId.for(CREATE_EXPENSE_INTENT),
          orgId,
          title: values.title,
          amount: values.amount,
          taxAmount: values.taxAmount || undefined,
          date: parsedDate,
          category: values.category,
          vehicleId: parsedVehicleId,
          status: values.status,
          vendor: values.vendor,
          vendorSupplierId: payeeSupplierId,
          payerId: parsedPayerId,
          paymentMethod: values.status === "PAID" ? values.paymentMethod : undefined,
          bankAccountId: bankPayment ? (values.bankAccountId as Id<"bankAccounts">) : undefined,
          notes: values.notes,
          isPrepaid: values.isPrepaid ?? false,
          amortizationMonths: values.isPrepaid ? values.amortizationMonths : undefined,
          amortizationStartDate: parsedStartDate ?? undefined,
          costBearer: supplierBears ? "SUPPLIER" : undefined,
        });
        toast.success(t("SpendDone_recorded"));
      }
      return true;
    } catch (error) {
      if (isConvexError(error)) {
        if (!expense) commandId.retire(CREATE_EXPENSE_INTENT);
        uncertain.current = null;
        setRetried(null);
      } else {
        uncertain.current = values;
        if (offeredBank) setRetried({ id: offeredBank._id, name: offeredBank.name, currency: offeredBank.currency });
      }
      toast.error(expenseRefusal(error, t));
      return false;
    } finally {
      busy.current = false;
    }
  }

  const payee = (
    <PayeeFields
      draft={draft}
      change={change}
      orgId={orgId}
      supplierBears={supplierBears}
      paid={paid}
      bearerName={selectedVehicle?.sourcedFromName}
    />
  );
  const paidFrom =
    expense && paid ? (
      <PaidFromText expense={expense} draft={draft} change={change} banks={bankOptions} error={says("source")} />
    ) : (
      <ExpensePaymentFields
        draft={draft}
        change={change}
        sourceError={says("source")}
        bankError={says("bank")}
        banks={bankOptions}
        retried={retried}
        paying={paying}
      />
    );
  const day = (
    <DayField
      label={t("SpendWhichDay")}
      hint={paying ? t("SpendPayDayHint") : undefined}
      value={draft.date}
      onChange={(date) => change({ date })}
      error={says("date")}
    />
  );
  const amount = amountSoFar(draft, money.code, expense?.amount);
  const { title, ok, note } = wordsOf({ expense, paid, paying });

  return (
    <WorkDialog
      title={t(title)}
      ok={t(ok)}
      about={paying && expense && <About title={expense.title} amount={money.format(expense.amount, money.code, amountScale(expense.amount, money.code))} car={chosenCar?.name} />}
      note={
        !expense && assistantProposal ? (
          <>
            {t("SpendRecordNote")}
            <ExpenseAssistantNotice proposal={assistantProposal} />
          </>
        ) : (
          note && t(note)
        )
      }
      onSubmit={save}
      onClose={() => onOpenChange(false)}
      onOpenFocus={!expense && assistantProposal ? focusAssistantNotice : focusFirstField}
    >
      <ExpenseLists
        orgId={orgId}
        // The short window has no question about a car. It only looks up the one the expense has.
        needsCars={!short || Boolean(expense?.vehicleId)}
        needsBank={needsBank}
        onCars={onCars}
        onTeam={setMemberships}
        onBanks={setBankOptions}
      />
      {short ? (
        <>
          {paidFrom}
          {day}
          <SelectField
            optional
            label={t("SpendWho")}
            value={draft.payerId ?? "none"}
            onChange={(payerId) => change({ payerId })}
            options={[["none", t("SpendNobody")], ...people]}
          />
          {payee}
        </>
      ) : (
        <>
          <TextField
            wide
            label={t("SpendWhat")}
            placeholder={t("SpendWhatHint")}
            value={draft.title}
            onChange={(what) => change({ title: what })}
            error={says("title")}
          />
          <TextField
            label={interpolate(t("SpendHowMuch"), { currency: money.label })}
            inputMode="decimal"
            value={draft.amount}
            onChange={(typed) => change({ amount: typed })}
            error={says("amount")}
          />
          {day}
          {paidFrom}
          <SelectField
            label={t("SpendWhichKind")}
            value={isNonPrepaidExpenseCategory(draft.category) ? draft.category : ""}
            onChange={(category) => change({ category })}
            options={[
              ...(isNonPrepaidExpenseCategory(draft.category) ? [] : [["", t("SpendNeedKind")] as const]),
              ...NON_PREPAID_EXPENSE_CATEGORIES.map((kind) => [kind, t(`SpendKind_${kind}`)] as const),
            ]}
            error={says("category")}
          />
          <CarField
            cars={availableVehicles}
            chosen={draft.vehicleId === "none" ? null : chosenCar}
            onChoose={(car) => {
              const sourced = (availableVehicles ?? lastCars)?.find(({ _id }) => _id === car?.id)?.sourceType === "SOURCED";
              setChosenCar(car);
              change({ vehicleId: car?.id ?? "none", ...(sourced ? {} : { costBearer: "SHOWROOM" }) });
            }}
          />
          {showBearer && (
            <BearerField
              bearer={draft.costBearer ?? "SHOWROOM"}
              paid={paid}
              supplierKnown={Boolean(selectedVehicle?.sourcedSupplierId)}
              onChange={(costBearer) =>
                // What the supplier bears carries no tax and is not spread; both go here, so the server need not refuse.
                change(costBearer === "SUPPLIER" ? { costBearer, tax: "0", several: false, months: "" } : { costBearer })
              }
            />
          )}
          {payee}
          <NoteField optional label={t("SpendNote")} value={draft.notes ?? ""} onChange={(notes) => change({ notes })} error={says("notes")} />
          <MoreDetails
            key={opened}
            draft={draft}
            change={change}
            says={says}
            startOpen={opened > 0 || hasMore(draft)}
            people={people}
            supplierBears={supplierBears}
          />
        </>
      )}
      {!paid && amount !== null && draft.source !== null && (draft.source === "UNPAID" || !isTooFine(amount, money.code)) && (
        <p role="status" className="rounded-[14px] bg-(--show-panel) px-4 py-3 font-semibold sm:col-span-full">
          {interpolate(t(`SpendWill_${draft.source}`), { amount: `${amountInFull(amount, money.code)} ${money.label}` })}
          {supplierBears && ` ${t("SpendWillSupplier")}`}
        </p>
      )}
    </WorkDialog>
  );
}

const timeOrCleared = (day: string | undefined) => (day ? new Date(day).getTime() : null);
const hasMore = (draft: ExpenseDraft) => Number(draft.tax) > 0 || (draft.payerId ?? "none") !== "none" || draft.several;

function carOf(expense: ExpenseDialogProps["expense"], unnamed: string): Match | null {
  return expense?.vehicleId ? { id: expense.vehicleId, name: expense.vehicleSummary ? carName(expense.vehicleSummary) : unnamed } : null;
}

type Person = readonly [id: string, name: string];
const payerOf = (expense: ExpenseDialogProps["expense"]): Person | null =>
  expense?.payerId ? [expense.payerId, expense.payerName ?? "—"] : null;

/**
 * The team, and whoever is named on this expense but not in the team as it was read: someone who left it, or someone
 * who was chosen before a later read failed. Who is sent as the payer is always one of those shown.
 */
function peopleOf(team: readonly { userId: string; userName: string }[], named: readonly (Person | null)[]): readonly Person[] {
  const people = team.map(({ userId, userName }): Person => [userId, userName]);
  for (const person of named) {
    if (person && !people.some(([id]) => id === person[0])) people.push(person);
  }
  return people;
}

function wordsOf({ expense, paid, paying }: Readonly<{ expense: ExpenseDialogProps["expense"]; paid: boolean; paying: boolean }>) {
  if (!expense) return { title: "SpendRecord", ok: "SpendRecordOk", note: "SpendRecordNote" } as const;
  if (paying) return { title: "SpendPayTitle", ok: "SpendPayOk", note: undefined } as const;
  return { title: "SpendEditTitle", ok: "SpendSave", note: paid ? ("SpendEditPaidNote" as const) : undefined } as const;
}

/** What a window is about: the expense, its amount, and the car when it has one. */
export function About({ title, amount, car }: Readonly<{ title: string; amount: string; car?: string }>): ReactNode {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4">
      <span className="min-w-0">
        <b className="block text-[1.0625rem]"><bdi>{title}</bdi></b>
        {car && <span className="block text-muted-foreground"><bdi>{car}</bdi></span>}
      </span>
      <b className="text-[1.125rem] tabular-nums"><bdi>{amount}</bdi></b>
    </div>
  );
}

/** The keyboard starts at the first question, not at the button that closes the window. */
function focusFirstField(event: Event) {
  const window = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  const first = window?.querySelector<HTMLElement>("fieldset input, fieldset select");
  if (!first) return;
  event.preventDefault();
  first.focus();
}
