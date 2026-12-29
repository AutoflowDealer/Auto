/**
 * The page's windows. They stand apart from what was read, so an answer that changes a list does not take one away.
 * What was typed and the identity of a command whose answer was lost stay here, whichever window is open.
 */
import { useState } from "react";
import { useMutation } from "convex/react";
import { ChoiceField, NoteField, TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useCommandIdentity, type CommandIdentity } from "@/hooks/useCommandIdentity";
import { dateInputToUtcMs, economicDateInputToMs, economicTodayDateInput, msToDateInput, todayDateInput } from "@/lib/dateInput";
import { getLocalizedErrorMessage } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import { DateField, Refusal } from "../page/DateField";
import { minorMoney } from "../page/minorMoney";
import { dayText, type Said } from "../page/said";
import { useOwnCurrency } from "../page/useOwnCurrency";
import { useTypedAmount, type TypedAmount } from "../page/useTypedAmount";
import { parseKnownCurrencyMinor } from "../setup/openingMoneyInput";
import { offerMoney } from "./Openings";
import type { BankName } from "./Places";
import { transferPlaces } from "./Transfers";
import type { CashReads, Offer, Transfer } from "./useCashReads";

export type CashWindow = Readonly<
  | { kind: "add" }
  | { kind: "target" | "stop"; bank: BankName }
  | { kind: "undo"; transfer: Transfer }
  | { kind: "late"; offer: Offer }
>;
type Shared = Readonly<{ orgId: Id<"organizations">; said: Said; reads: CashReads; onClose: () => void }>;
type Command = Readonly<{ command: CommandIdentity }>;

const LONGEST_REASON = 500;

/** Whether the bank moved away from what its window says. Not known while the banks' records cannot be read: the server decides. */
function accountNow({ accounts }: CashReads, { id }: BankName) {
  if (accounts.state !== "ready") return undefined;
  return accounts.data.find(({ _id }) => _id === id) ?? null;
}

type Bank = Readonly<{
  name: string;
  bankName: string;
  accountNumber: string;
  iban: string;
  /** Null until someone types one: the dealership's own. */
  currency: string | null;
  balance: TypedAmount;
  day: string;
  target: "yes" | "no";
  notes: string;
}>;
const newBank = (): Bank => ({
  name: "", bankName: "", accountNumber: "", iban: "", currency: null, balance: { text: "0" }, day: todayDateInput(), target: "no", notes: "",
});

/** The balance on the statement, which may be below zero. Null when it is not an amount in that currency. */
function statementMinor(typed: string, currency: string): number | null {
  const stated = typed.trim() || "0";
  const below = stated.startsWith("-");
  const minor = parseKnownCurrencyMinor(below ? stated.slice(1) : stated, currency);
  return minor !== null && below ? -minor : minor;
}

function AddBank({ orgId, said: { t }, form, onForm, onClose }: Omit<Shared, "reads"> & Readonly<{ form: Bank; onForm: (form: Bank) => void }>) {
  const create = useMutation(api.bankAccounts.create);
  const read = useOwnCurrency(orgId);
  // Empty until it is read, and nothing is sent without one: it is then theirs to write, never guessed.
  const own = read.state === "ready" ? read.data : "";
  const [tried, setTried] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const currency = (form.currency ?? own).trim().toUpperCase();
  const minor = statementMinor(form.balance.text, currency);
  const day = dateInputToUtcMs(form.day);
  const goodCurrency = /^[A-Z]{3}$/.test(currency);
  const change = (part: Partial<Bank>) => onForm({ ...form, ...part });
  // A currency that somebody wrote does not change under the balance.
  const filledIn = form.currency === null && own ? own : null;
  const { write, stands, changed } = useTypedAmount(t, form.balance, (balance) => change({ balance }), filledIn);

  async function add(): Promise<boolean> {
    setTried(true);
    setRefusal(null);
    if (!stands() || !form.name.trim() || !goodCurrency || minor === null || !Number.isSafeInteger(day)) return false;
    try {
      await create({
        orgId,
        name: form.name.trim(),
        bankName: form.bankName.trim() || undefined,
        iban: form.iban.trim() || undefined,
        accountNumber: form.accountNumber.trim() || undefined,
        currency,
        openingBalanceMinor: minor,
        openingBalanceDate: day,
        isReconciliationTarget: form.target === "yes",
        notes: form.notes.trim() || undefined,
      });
    } catch (error) {
      setRefusal(getLocalizedErrorMessage(error, t));
      return false;
    }
    onForm(newBank());
    toast.success(t("BankAccountCreated"));
    return true;
  }
  return (
    <WorkDialog title={t("CashPageAdd")} note={t("CashPageAddNote")} ok={t("CashPageAddDo")} onSubmit={add} onClose={onClose}>
      <TextField
        wide
        label={t("CashPageName")}
        hint={t("CashPageNameHint")}
        error={tried && !form.name.trim() ? t("CashPageNeedName") : undefined}
        value={form.name}
        onChange={(name) => change({ name })}
      />
      <TextField optional label={t("CashPageBank")} value={form.bankName} onChange={(bankName) => change({ bankName })} />
      <TextField optional label={t("CashPageNumber")} value={form.accountNumber} onChange={(accountNumber) => change({ accountNumber })} />
      <TextField optional wide label={t("CashPageIban")} value={form.iban} onChange={(iban) => change({ iban })} />
      <TextField
        label={t("CashPageCurrency")}
        hint={read.state === "ready" ? undefined : t(read.state === "loading" ? "CashPageReadsCurrency" : "CashPageNoCurrency")}
        error={tried && !goodCurrency ? t("CashPageNeedCurrency") : undefined}
        value={form.currency ?? own}
        onChange={(typed) => change({ currency: typed.toUpperCase().slice(0, 3) })}
      />
      <DateField
        label={t("CashPageStatementDay")}
        error={tried && !Number.isSafeInteger(day) ? t("CashPageNeedDay") : undefined}
        value={form.day}
        onChange={(next) => change({ day: next })}
      />
      <TextField
        wide
        inputMode="decimal"
        label={t("CashPageStatement")}
        hint={t("CashPageStatementHint")}
        error={tried && goodCurrency && minor === null ? t("BankStatementAmountInvalid") : undefined}
        value={form.balance.text}
        onChange={write}
      />
      <ChoiceField
        wide
        label={t("CashPageAskTarget")}
        value={form.target}
        onChange={(target) => change({ target })}
        options={[["no", t("CashPageNo")], ["yes", t("CashPageYes")]]}
      />
      <NoteField optional label={t("CashPageNotes")} value={form.notes} onChange={(notes) => change({ notes })} />
      <Refusal>{changed ?? refusal}</Refusal>
    </WorkDialog>
  );
}

function MatchHere({ orgId, said: { t }, reads, bank, onClose }: Shared & Readonly<{ bank: BankName }>) {
  const setTarget = useMutation(api.bankAccounts.setReconciliationTarget);
  const [refusal, setRefusal] = useState<string | null>(null);
  async function choose(): Promise<boolean> {
    setRefusal(null);
    const account = accountNow(reads, bank);
    if (account === null || account?.isReconciliationTarget) {
      setRefusal(t("CashPageMoved"));
      return false;
    }
    try {
      await setTarget({ orgId, bankAccountId: bank.id });
    } catch (error) {
      setRefusal(getLocalizedErrorMessage(error, t));
      return false;
    }
    toast.success(t("ReconciliationTargetUpdated"));
    return true;
  }
  return (
    <WorkDialog
      title={interpolate(t("CashPageTargetTitle"), { bank: `\u2068${bank.name}\u2069` })}
      note={t("CashPageTargetNote")}
      ok={t("CashPageTargetDo")}
      onSubmit={choose}
      onClose={onClose}
    >
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

function StopBank({ orgId, said: { t }, reads, bank, onClose }: Shared & Readonly<{ bank: BankName }>) {
  const stop = useMutation(api.bankAccounts.deactivate);
  const [refusal, setRefusal] = useState<string | null>(null);
  const account = accountNow(reads, bank);
  async function stopIt(): Promise<boolean> {
    setRefusal(null);
    if (account === null) {
      setRefusal(t("CashPageMoved"));
      return false;
    }
    try {
      await stop({ orgId, bankAccountId: bank.id });
    } catch (error) {
      setRefusal(getLocalizedErrorMessage(error, t));
      return false;
    }
    toast.success(t("BankAccountDeactivated"));
    return true;
  }
  return (
    <WorkDialog
      title={interpolate(t("CashPageStopTitle"), { bank: `\u2068${bank.name}\u2069` })}
      note={t("CashPageStopNote")}
      ok={t("CashPageStopDo")}
      onSubmit={stopIt}
      onClose={onClose}
    >
      {account?.isReconciliationTarget && <p className="font-bold text-(--show-amber-text) sm:col-span-full">{t("CashPageStopTarget")}</p>}
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

type Undo = Readonly<{ date: string; reason: string }>;

function UndoTransfer({ orgId, said, reads, transfer, draft, onDraft, command, onClose }: Shared & Command & Readonly<{
  transfer: Transfer;
  draft: Undo;
  onDraft: (draft: Undo) => void;
}>) {
  const { t } = said;
  const reverse = useMutation(api.bankTransfers.reverse);
  const [tried, setTried] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const first = msToDateInput(transfer.accountingDate);
  const last = economicTodayDateInput();
  // On its own day the transfer keeps its own time: the server refuses to undo it before it happened.
  const accountingDate = draft.date === first ? transfer.accountingDate : economicDateInputToMs(draft.date);
  const goodDate = Number.isSafeInteger(accountingDate) && draft.date >= first && draft.date <= last;
  const reason = draft.reason.trim();
  const why = reason ? (reason.length > LONGEST_REASON ? t("CashPageLongWhy") : undefined) : t("CashPageNeedWhy");

  async function undo(): Promise<boolean> {
    setTried(true);
    setRefusal(null);
    if (why || !goodDate) return false;
    const row = reads.transfers.state === "ready" ? reads.transfers.data?.transfers.find(({ eventId }) => eventId === transfer.eventId) : undefined;
    if (row?.reversed) {
      setRefusal(t("CashPageMoved"));
      return false;
    }
    const intent = JSON.stringify([orgId, transfer.eventId, accountingDate, reason]);
    const idempotencyKey = command.for(intent);
    if (typeof idempotencyKey !== "string") return false;
    try {
      await reverse({ orgId, eventId: transfer.eventId, accountingDate, reason, idempotencyKey });
    } catch (error) {
      console.error(error);
      setRefusal(t("BankTransferReverseFailed"));
      return false;
    }
    command.retire(intent);
    toast.success(t("BankTransferReversed"));
    return true;
  }
  return (
    <WorkDialog
      title={t("CashPageUndoTitle")}
      about={
        <>
          <p>
            {interpolate(t("CashPageUndoNote"), {
              amount: minorMoney(said, { minor: transfer.amountMinor, currency: transfer.currency }),
              ...transferPlaces(said, transfer),
            })}
          </p>
          <p className="text-[0.9375rem] text-muted-foreground">{t("CashPageReference")}: <bdi>{transfer.reference || "—"}</bdi></p>
        </>
      }
      ok={t("CashPageUndoDo")}
      onSubmit={undo}
      onClose={onClose}
    >
      <DateField
        label={t("CashPageUndoWhen")}
        hint={goodDate || !tried ? t("CashPageUndoRange") : undefined}
        error={tried && !goodDate ? t("CashPageUndoRange") : undefined}
        min={first}
        max={last}
        value={draft.date}
        onChange={(date) => onDraft({ ...draft, date })}
      />
      <NoteField
        label={t("CashPageUndoWhy")}
        error={tried ? why : undefined}
        value={draft.reason}
        onChange={(typed) => onDraft({ ...draft, reason: typed })}
      />
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

function RecordOpening({ orgId, said, reads, offer, command, onClose }: Shared & Command & Readonly<{ offer: Offer }>) {
  const { t } = said;
  const post = useMutation(api.bankAccounts.postLateOpeningBalance);
  const [refusal, setRefusal] = useState<string | null>(null);

  /** What the window says is still what the server offers. */
  function stands(): boolean {
    if (reads.offers.state !== "ready") return true;
    const now = reads.offers.data.find(({ bankAccountId }) => bankAccountId === offer.bankAccountId);
    return Boolean(now?.canPostLateOpening) && now?.amountMinor === offer.amountMinor && now?.openingBalanceDate === offer.openingBalanceDate;
  }
  async function record(): Promise<boolean> {
    setRefusal(null);
    if (!stands()) {
      setRefusal(t("CashPageMoved"));
      return false;
    }
    const intent = JSON.stringify([orgId, offer.bankAccountId]);
    const idempotencyKey = command.for(intent);
    if (typeof idempotencyKey !== "string") return false;
    try {
      // The figures in this window go along to be compared only: the server records what the bank's own record holds.
      await post({
        orgId,
        bankAccountId: offer.bankAccountId,
        idempotencyKey,
        expectedAmountMinor: offer.amountMinor,
        expectedOpeningBalanceDate: offer.openingBalanceDate,
      });
    } catch (error) {
      setRefusal(getLocalizedErrorMessage(error, t));
      return false;
    }
    command.retire(intent);
    toast.success(t("BankLateOpeningPosted"));
    return true;
  }
  const less = offer.amountMinor < 0;
  return (
    <WorkDialog
      title={interpolate(t("CashPageLateTitle"), { bank: `\u2068${offer.name}\u2069` })}
      about={
        <p className="font-semibold">
          {interpolate(t(less ? "CashPageLateAskLess" : "CashPageLateAsk"), {
            bank: `\u2068${offer.name}\u2069`,
            amount: minorMoney(said, { minor: Math.abs(offer.amountMinor), currency: offer.currency }),
            day: dayText(said, offer.openingBalanceDate),
          })}
        </p>
      }
      note={t("CashPageLateOnce")}
      ok={interpolate(t("CashPageLateDo"), { amount: offerMoney(said, offer) })}
      onSubmit={record}
      onClose={onClose}
    >
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

export function CashWindows({ opened, onClose, ...rest }: Omit<Shared, "onClose"> & Readonly<{
  opened: CashWindow | null;
  onClose: (window: CashWindow | null) => void;
}>) {
  const command = useCommandIdentity();
  const [form, setForm] = useState(newBank);
  const [undos, setUndos] = useState<Readonly<Record<string, Undo>>>({});
  // The window this was drawn for: a save that ends late does not close the one opened since.
  const shared: Shared = { ...rest, onClose: () => onClose(opened) };
  switch (opened?.kind) {
    case "add":
      return <AddBank {...shared} form={form} onForm={setForm} />;
    case "target":
      return <MatchHere key={opened.bank.id} {...shared} bank={opened.bank} />;
    case "stop":
      return <StopBank key={opened.bank.id} {...shared} bank={opened.bank} />;
    case "undo": {
      const { eventId } = opened.transfer;
      return (
        <UndoTransfer
          key={eventId}
          {...shared}
          transfer={opened.transfer}
          command={command}
          draft={undos[eventId] ?? { date: economicTodayDateInput(), reason: "" }}
          onDraft={(draft) => setUndos((all) => ({ ...all, [eventId]: draft }))}
        />
      );
    }
    case "late":
      return <RecordOpening key={opened.offer.bankAccountId} {...shared} offer={opened.offer} command={command} />;
    default:
      return null;
  }
}
