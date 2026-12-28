/**
 * The page's windows. They stand apart from what was read, so an answer that changes the page does not take one away.
 * What was typed and the identity of a movement whose answer was lost stay here, whichever window is open.
 */
import { useState } from "react";
import { useMutation } from "convex/react";
import { outlineButton } from "@/components/page-kit/styles";
import { ChoiceField, NoteField, SelectField, TextField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useCommandIdentity, type CommandIdentity } from "@/hooks/useCommandIdentity";
import { getLocalizedErrorMessage } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import type { Read } from "../front/useAccountingReads";
import { Refusal } from "../page/DateField";
import { Fact, facts, MinorAmount } from "../page/MoneyLine";
import { minorMoney } from "../page/minorMoney";
import type { Said } from "../page/said";
import { useOwnCurrency } from "../page/useOwnCurrency";
import { useTypedAmount, type TypedAmount } from "../page/useTypedAmount";
import { parseKnownCurrencyMinor } from "../setup/openingMoneyInput";
import { canOpen, counted, moment } from "./drawerView";
import type { DrawerReads, Session } from "./useDrawerReads";

export type DrawerWindow = Readonly<{ kind: "open" } | { kind: "start" | "write" | "move" | "approve"; session: Session }>;
type Shared = Readonly<{
  orgId: Id<"organizations">;
  said: Said;
  sessions: DrawerReads["sessions"];
  onClose: () => void;
}>;
type OfBox = Shared & Readonly<{ session: Session }>;
type Typed = Readonly<{ typed: string; onTyped: (typed: string) => void }>;
const NO_FLOAT: TypedAmount = { text: "" };

/** Whether the box is still where its window found it. While the boxes cannot be read, the server decides. */
function stands(sessions: DrawerReads["sessions"], { _id, status }: Session): boolean {
  return sessions.state !== "ready" || sessions.data.some((now) => now._id === _id && now.status === status);
}

/** Sends a command, and keeps the window open with the reason when it cannot be sent or is refused. */
function useSending(t: Said["t"]) {
  const [refusal, setRefusal] = useState<string | null>(null);
  async function send(stillStands: boolean, command: () => Promise<unknown>, done: string): Promise<boolean> {
    setRefusal(null);
    if (!stillStands) {
      setRefusal(t("BoxMoved"));
      return false;
    }
    try {
      await command();
    } catch (error) {
      setRefusal(getLocalizedErrorMessage(error, t));
      return false;
    }
    toast.success(t(done));
    return true;
  }
  return { refusal, send };
}

/** What pressing the button will do, once what was typed can be read. */
const Effect = ({ children }: Readonly<{ children: string }>) => <p className="font-semibold sm:col-span-full">{children}</p>;

/** Which box a window is about, when it is not today's. */
const about = (said: Said, { openedAt }: Session) => (
  <p className="text-[0.9375rem] text-muted-foreground">{interpolate(said.t("BoxOpenedOn"), { when: moment(said, openedAt) })}</p>
);

type Opening = Shared & Readonly<{ float: TypedAmount; onFloat: (float: TypedAmount) => void }>;

/** Reads the currency while this window is open only. */
const OpenBox = (props: Opening) => <OpenBoxIn {...props} own={useOwnCurrency(props.orgId)} />;

function OpenBoxIn({ orgId, said, sessions, onClose, float, onFloat, own }: Opening & Readonly<{ own: Read<string> }>) {
  const { t } = said;
  const openBox = useMutation(api.cashDrawer.open);
  // Without it an amount cannot be put in its minor units, so nothing is sent.
  const currency = own.state === "ready" ? own.data : null;
  const [tried, setTried] = useState(false);
  const { refusal, send } = useSending(t);
  const { write, stands: amountStands, changed } = useTypedAmount(t, float, onFloat, currency);
  const minor = currency === null ? null : parseKnownCurrencyMinor(float.text, currency);
  async function submit() {
    setTried(true);
    if (!amountStands() || currency === null || minor === null) return false;
    const stillStands = sessions.state !== "ready" || canOpen(sessions.data);
    // The currency can still change on the way to the server, which refuses the amount then.
    const sent = await send(stillStands, () => openBox({ orgId, openingFloatMinor: minor, expectedCurrency: currency }), "CashDrawerOpened");
    if (sent) onFloat(NO_FLOAT);
    return sent;
  }
  return (
    <WorkDialog title={t("BoxOpenTitle")} ok={t("BoxOpenDo")} onSubmit={submit} onClose={onClose}>
      <TextField
        wide
        inputMode="decimal"
        label={t("BoxOpenAmount")}
        hint={t("BoxOpenHint")}
        error={tried && currency !== null && minor === null ? t("BoxNeedAmount") : undefined}
        value={float.text}
        onChange={write}
      />
      {currency !== null && minor !== null && <Effect>{interpolate(t("BoxOpenReview"), { amount: minorMoney(said, { minor, currency }) })}</Effect>}
      {own.state === "loading" && <p role="status" className="font-bold text-(--show-amber-text) sm:col-span-full">{t("BoxReadsCurrency")}</p>}
      <Refusal>{own.state === "failed" || own.state === "off" ? t("BoxNoCurrency") : changed ?? refusal}</Refusal>
    </WorkDialog>
  );
}

function StartCount({ orgId, said, sessions, session, onClose }: OfBox) {
  const { t } = said;
  const beginCount = useMutation(api.cashDrawer.beginCount);
  const { refusal, send } = useSending(t);
  return (
    <WorkDialog
      title={t("BoxStartTitle")}
      about={about(said, session)}
      note={t("BoxStartNote")}
      ok={t("BoxDoStart")}
      onSubmit={() => send(stands(sessions, session), () => beginCount({ orgId, sessionId: session._id }), "CashDrawerCountingStarted")}
      onClose={onClose}
    >
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

function WriteCount({ orgId, said, sessions, session, onClose, typed, onTyped }: OfBox & Typed) {
  const { t } = said;
  const closeBox = useMutation(api.cashDrawer.close);
  const [tried, setTried] = useState(false);
  const { refusal, send } = useSending(t);
  const minor = parseKnownCurrencyMinor(typed, session.currency);
  async function submit() {
    setTried(true);
    if (minor === null) return false;
    return send(
      stands(sessions, session),
      () => closeBox({ orgId, sessionId: session._id, closingCountMinor: minor }),
      "CashDrawerClosed",
    );
  }
  return (
    <WorkDialog title={t("BoxWriteTitle")} about={about(said, session)} ok={t("BoxWriteDo")} onSubmit={submit} onClose={onClose}>
      <TextField
        wide
        inputMode="decimal"
        label={t("BoxWriteAmount")}
        hint={t("BoxWriteHint")}
        error={tried && minor === null ? t("BoxNeedAmount") : undefined}
        value={typed}
        onChange={onTyped}
      />
      {minor !== null && (
        <Effect>{interpolate(t("BoxWriteReview"), { amount: minorMoney(said, { minor, currency: session.currency }) })}</Effect>
      )}
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

type MoveType = "SALE" | "HANDOVER" | "PAYOUT";
type Move = Readonly<{ type: MoveType | null; amount: string; notes: string }>;
const NO_MOVE: Move = { type: null, amount: "", notes: "" };

function RecordMove({ orgId, said, sessions, session, onClose, draft, onDraft, command }: OfBox & Readonly<{
  draft: Move;
  onDraft: (draft: Move) => void;
  command: CommandIdentity;
}>) {
  const { t } = said;
  const recordMovement = useMutation(api.cashDrawer.recordMovement);
  const [tried, setTried] = useState(false);
  const { refusal, send } = useSending(t);
  const { type } = draft;
  const minor = parseKnownCurrencyMinor(draft.amount, session.currency);
  const amountError = minor === null ? t("BoxNeedAmount") : minor === 0 ? t("BoxNeedMore") : undefined;
  const change = (part: Partial<Move>) => onDraft({ ...draft, ...part });
  async function submit() {
    setTried(true);
    if (type === null || minor === null || minor === 0) return false;
    const notes = draft.notes.trim() || undefined;
    const intent = JSON.stringify([orgId, session._id, type, minor, notes]);
    const sent = await send(
      stands(sessions, session),
      () => recordMovement({ orgId, sessionId: session._id, type, amountMinor: minor, notes, idempotencyKey: command.for(intent) }),
      "CashMovementRecorded",
    );
    if (sent) {
      command.retire(intent);
      onDraft(NO_MOVE);
    }
    return sent;
  }
  return (
    <WorkDialog title={t("BoxMoveTitle")} about={about(said, session)} note={t("BoxMoveNote")} ok={t("BoxMoveDo")} onSubmit={submit} onClose={onClose}>
      <ChoiceField
        wide
        label={t("BoxMoveWhat")}
        error={tried && type === null ? t("BoxNeedWhat") : undefined}
        value={type}
        onChange={(next) => change({ type: next })}
        options={[["SALE", t("BoxSale")], ["HANDOVER", t("BoxHandover")], ["PAYOUT", t("BoxPayout")]]}
      />
      <TextField
        wide
        inputMode="decimal"
        label={t("BoxMoveAmount")}
        error={tried ? amountError : undefined}
        value={draft.amount}
        onChange={(amount) => change({ amount })}
      />
      <NoteField optional label={t("BoxMoveWhy")} value={draft.notes} onChange={(notes) => change({ notes })} />
      {type !== null && minor !== null && minor > 0 && (
        <Effect>
          {interpolate(t(type === "PAYOUT" ? "BoxMoveTakes" : "BoxMoveAdds"), { amount: minorMoney(said, { minor, currency: session.currency }) })}
        </Effect>
      )}
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

/** What the window says about the banks when there is none to choose: still read, not read, too many, or none. */
function banksWord(banks: DrawerReads["banks"]): string | null {
  if (banks.state === "failed") return "BoxBanksUnread";
  if (banks.state !== "ready") return "BoxBanksReading";
  if (banks.data.truncated) return "CashDrawerTooManyBanks";
  return banks.data.banks.length === 0 ? "CashDrawerNoDepositBank" : null;
}

function Approve({ orgId, said, sessions, session, onClose, banks, onRetryBanks }: OfBox & Readonly<{
  banks: DrawerReads["banks"];
  onRetryBanks: () => void;
}>) {
  const { t } = said;
  const approveVariance = useMutation(api.cashDrawer.approveVariance);
  const [tried, setTried] = useState(false);
  const [chosen, setChosen] = useState("");
  const { refusal, send } = useSending(t);
  const figures = counted(session);
  // An empty box has nothing to put in a bank, and the server is not told one.
  const needsBank = (session.closingCountMinor ?? 0) > 0;
  const word = needsBank ? banksWord(banks) : null;
  const offered = banks.state === "ready" && word === null ? banks.data.banks : [];
  // A bank the server offers no more cannot be sent.
  const bank = offered.find(({ _id }) => _id === chosen);

  async function submit() {
    setTried(true);
    const { _id: sessionId } = session;
    if (!needsBank) return send(stands(sessions, session), () => approveVariance({ orgId, sessionId }), "CashDrawerApproved");
    if (!bank) return false;
    const { _id: bankAccountId } = bank;
    return send(stands(sessions, session), () => approveVariance({ orgId, sessionId, bankAccountId }), "CashDrawerApproved");
  }
  const amount = figures ? minorMoney(said, figures.by) : "";
  const title = { none: "BoxApproveRight", short: "BoxApproveShort", over: "BoxApproveOver" }[figures?.gap ?? "none"];
  return (
    <WorkDialog
      title={interpolate(t(title), { amount })}
      about={
        figures && (
          <dl className={facts}>
            <Fact name={t("BoxExpected")}><MinorAmount amount={figures.expected} said={said} /></Fact>
            <Fact name={t("BoxCounted")}><MinorAmount amount={figures.counted} said={said} /></Fact>
          </dl>
        )
      }
      ok={t("BoxApproveDo")}
      onSubmit={submit}
      onClose={onClose}
    >
      <Effect>
        {needsBank && figures ? interpolate(t("BoxApproveMoves"), { amount: minorMoney(said, figures.counted) }) : t("BoxApproveNothing")}
      </Effect>
      {word === null ? (
        needsBank && (
          <SelectField
            wide
            label={t("BoxWhichBank")}
            error={tried && !bank ? t("BoxNeedBank") : undefined}
            value={bank?._id ?? ""}
            onChange={setChosen}
            options={[["", t("BoxPickBank")], ...offered.map(({ _id, name, currency }) => [_id, `${name} · ${currency}`] as const)]}
          />
        )
      ) : (
        <div className="sm:col-span-full">
          <p role={banks.state === "loading" ? "status" : "alert"} className="font-bold text-(--show-amber-text)">{t(word)}</p>
          {banks.state === "failed" && (
            <button type="button" onClick={onRetryBanks} className={`${outlineButton} mt-3`}>{t("WorkRetry")}</button>
          )}
        </div>
      )}
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

export function DrawerWindows({ opened, onClose, banks, onRetryBanks, ...rest }: Omit<Shared, "onClose"> & Readonly<{
  /** Null also when this person may not do it, or no longer. */
  opened: DrawerWindow | null;
  onClose: (window: DrawerWindow | null) => void;
  banks: Read<Extract<DrawerReads["banks"], { state: "ready" }>["data"]>;
  onRetryBanks: () => void;
}>) {
  const command = useCommandIdentity();
  const [float, setFloat] = useState(NO_FLOAT);
  const [counts, setCounts] = useState<Readonly<Record<string, string>>>({});
  const [moves, setMoves] = useState<Readonly<Record<string, Move>>>({});
  if (!opened) return null;
  // The window this was drawn for: a save that ends late does not close the one opened since.
  const shared: Shared = { ...rest, onClose: () => onClose(opened) };
  if (opened.kind === "open") return <OpenBox {...shared} float={float} onFloat={setFloat} />;
  const { kind, session } = opened;
  const { _id: id } = session;
  switch (kind) {
    case "start":
      return <StartCount key={id} {...shared} session={session} />;
    case "write":
      return (
        <WriteCount
          key={id}
          {...shared}
          session={session}
          typed={counts[id] ?? ""}
          onTyped={(typed) => setCounts((all) => ({ ...all, [id]: typed }))}
        />
      );
    case "move":
      return (
        <RecordMove
          key={id}
          {...shared}
          session={session}
          command={command}
          draft={moves[id] ?? NO_MOVE}
          onDraft={(draft) => setMoves((all) => ({ ...all, [id]: draft }))}
        />
      );
    case "approve":
      return <Approve key={id} {...shared} session={session} banks={banks} onRetryBanks={onRetryBanks} />;
  }
}
