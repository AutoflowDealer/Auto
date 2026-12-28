/**
 * The page's windows. They stand apart from what was read, so an answer that changes the page does not take one away.
 * What was typed or read from a file stays here, whichever window is open.
 */
import { useState } from "react";
import { useMutation } from "convex/react";
import { outlineButton } from "@/components/page-kit/styles";
import { ChoiceField, NoteField } from "@/components/tasks/TaskFields";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { OpeningDepositRefundDialog } from "@/components/customers/OpeningDepositRefundDialog";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { getLocalizedErrorMessage } from "@/lib/errors";
import { interpolate } from "@/lib/i18n/interpolate";
import { OpeningRefundReturnDialog } from "../bankAccounts/OpeningRefundReturnDialog";
import { Refusal } from "../page/DateField";
import { Fact, facts, MinorAmount, MoneyLine } from "../page/MoneyLine";
import { minorMoney } from "../page/minorMoney";
import type { Said } from "../page/said";
import { amountOf, bankOf, dayAt, foundFor, memoOf, MOST_FOUND, nameOf, type Bank } from "./matchView";
import { NO_FILE, UploadStatement, type StatementFile } from "./UploadStatement";
import type { Candidate, MatchReads, StatementLine } from "./useMatchReads";

export type MatchWindow = Readonly<
  | { kind: "upload"; bank: Bank }
  | { kind: "match"; bank: Bank; line: StatementLine; found: readonly Candidate[] }
  | { kind: "skip" | "undo" | "returned" | "refund"; bank: Bank; line: StatementLine }
>;
export type Shared = Readonly<{
  orgId: Id<"organizations">;
  said: Said;
  reads: MatchReads;
  bank: Bank;
  onClose: () => void;
}>;
type OfLine = Shared & Readonly<{ line: StatementLine }>;

/**
 * Whether the latest answer still has the line where its window found it, and matched with the same movement of ours if it
 * was matched. While the statement cannot be read, the server decides.
 */
function stands({ lines }: MatchReads, { _id, status, matchedJournalLineId }: StatementLine): boolean {
  return (
    lines.state !== "ready" ||
    lines.data.some((now) => now._id === _id && now.status === status && now.matchedJournalLineId === matchedJournalLineId)
  );
}

/** Sends a command, and keeps the window open with the reason when it cannot be sent or is refused. */
function useSending(t: Said["t"]) {
  const [refusal, setRefusal] = useState<string | null>(null);
  function refuse(why: string) {
    setRefusal(t(why));
    return false;
  }
  async function send(stillStands: boolean, command: () => Promise<unknown>, done: string): Promise<boolean> {
    setRefusal(null);
    if (!stillStands) return refuse("MatchMoved");
    try {
      await command();
    } catch (error) {
      setRefusal(getLocalizedErrorMessage(error, t));
      return false;
    }
    toast.success(t(done));
    return true;
  }
  return { refusal, refuse, send };
}

/** Which line a window is about. */
const about = (said: Said, bank: Bank, line: StatementLine) => (
  <MoneyLine name={nameOf(said, line)} small={dayAt(said, line.statementDate)}>
    <MinorAmount amount={amountOf(bank, line)} said={said} />
  </MoneyLine>
);

/**
 * Our movements to choose from, in the server's order. Those that look the same are numbered, as nothing else tells them
 * apart. The browser shows a run of spaces as one, so they are compared that way.
 */
function choices(said: Said, found: readonly Candidate[]) {
  const looks = found.map((one) => `\u2068${memoOf(said, one).replace(/\s+/g, " ")}\u2069 · ${dayAt(said, one.accountingDate)}`);
  const options = found.map(({ journalLineId }, index) => {
    const look = looks[index]!;
    const all = looks.filter((other) => other === look).length;
    const n = looks.slice(0, index + 1).filter((other) => other === look).length;
    return [journalLineId, all > 1 ? `${look} · ${interpolate(said.t("MatchPickAlike"), { n, all })}` : look] as const;
  });
  const hints = [said.t("MatchPickHint")];
  if (found.length >= MOST_FOUND) hints.push(interpolate(said.t("MatchPickMost"), { n: MOST_FOUND }));
  if (new Set(looks).size < looks.length) hints.push(said.t("MatchPickSame"));
  return { options, hint: hints.join(" ") };
}

function MatchOne({ orgId, said, reads, bank, line, found, onClose }: OfLine & Readonly<{ found: readonly Candidate[] }>) {
  const { t } = said;
  const confirmMatch = useMutation(api.bankReconciliation.confirmMatch);
  // With several, none is chosen for anyone.
  const [picked, setPicked] = useState<Id<"journalLines"> | null>(null);
  const [tried, setTried] = useState(false);
  const { refusal, send } = useSending(t);
  const only = found.length === 1 ? found[0] : undefined;
  const chosen = only?.journalLineId ?? picked;

  /** Our movement may have been matched with another line since the window opened. */
  function stillFound(id: Id<"journalLines">): boolean {
    const now = foundFor(reads.found, line._id);
    return stands(reads, line) && (typeof now === "string" || now.some(({ journalLineId }) => journalLineId === id));
  }
  async function submit() {
    setTried(true);
    if (!chosen) return false;
    return send(stillFound(chosen), () => confirmMatch({ orgId, statementLineId: line._id, journalLineId: chosen }), "MatchWasDone");
  }
  return (
    <WorkDialog
      title={t(only ? "MatchOneTitle" : "MatchPickTitle")}
      about={
        only ? (
          <dl className={facts}>
            <Fact name={t("MatchAtBank")}><bdi>{nameOf(said, line)}</bdi></Fact>
            <Fact name={t("MatchAtUs")}><bdi>{memoOf(said, only)}</bdi></Fact>
            <Fact name={t("MatchBankDay")}>{dayAt(said, line.statementDate)}</Fact>
            <Fact name={t("MatchOurDay")}>{dayAt(said, only.accountingDate)}</Fact>
            <Fact name={t("MatchAmount")}><MinorAmount amount={amountOf(bank, line)} said={said} /></Fact>
          </dl>
        ) : (
          about(said, bank, line)
        )
      }
      note={t("MatchNoChange")}
      ok={t("MatchDo")}
      onSubmit={submit}
      onClose={onClose}
    >
      {!only && (
        <ChoiceField
          wide
          label={t("MatchAtUs")}
          error={tried && !chosen ? t("MatchNeedPick") : undefined}
          value={picked}
          onChange={setPicked}
          {...choices(said, found)}
        />
      )}
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

function Skip({ orgId, said, reads, bank, line, onClose, reason, onReason }: OfLine & Readonly<{
  reason: string;
  onReason: (reason: string) => void;
}>) {
  const { t } = said;
  const ignoreLine = useMutation(api.bankReconciliation.ignoreLine);
  const [tried, setTried] = useState(false);
  const { refusal, send } = useSending(t);
  const missing = !reason.trim();
  async function submit() {
    setTried(true);
    if (missing) return false;
    return send(stands(reads, line), () => ignoreLine({ orgId, statementLineId: line._id, reason }), "MatchWasSkipped");
  }
  return (
    <WorkDialog title={t("MatchSkipTitle")} about={about(said, bank, line)} note={t("MatchSkipNote")} ok={t("MatchSkipDo")} onSubmit={submit} onClose={onClose}>
      <NoteField label={t("MatchSkipWhy")} error={tried && missing ? t("MatchNeedWhy") : undefined} value={reason} onChange={onReason} />
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

function Undo({ orgId, said, reads, bank, line, onClose }: OfLine) {
  const { t } = said;
  const unmatch = useMutation(api.bankReconciliation.unmatch);
  const { refusal, refuse, send } = useSending(t);
  async function submit() {
    // The server does not check which movement the line is matched with, so nothing is undone unseen.
    if (reads.lines.state !== "ready") return refuse("MatchUndoUnread");
    return send(stands(reads, line), () => unmatch({ orgId, statementLineId: line._id }), "MatchWasUndone");
  }
  return (
    <WorkDialog
      title={t("MatchUndoTitle")}
      about={about(said, bank, line)}
      note={t("MatchUndoNote")}
      ok={t("MatchUndoDo")}
      onSubmit={submit}
      onClose={onClose}
    >
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

/** The refund behind a transfer that came back from the bank: still read, not read, none waiting, or its own window. */
function Refund({ orgId, said, reads: { refund }, onClose, onRetry }: OfLine & Readonly<{ onRetry: () => void }>) {
  const { t } = said;
  if (refund.state === "ready" && refund.data) {
    const { depositId, reserved, currency, amountMinor } = refund.data;
    return (
      <OpeningDepositRefundDialog
        orgId={orgId}
        depositId={depositId}
        reserved={reserved}
        currency={currency}
        amountLabel={minorMoney(said, { minor: amountMinor, currency })}
        onClose={onClose}
      />
    );
  }
  return (
    <WorkDialog title={t("OpeningRefundArchivedRecovery")} onClose={onClose}>
      {refund.state === "failed" ? (
        <div role="alert">
          <p className="font-bold text-(--show-amber-text)">{t("MatchRefundUnread")}</p>
          <button type="button" onClick={onRetry} className={`${outlineButton} mt-3`}>{t("WorkRetry")}</button>
        </div>
      ) : (
        <p role="status">{t(refund.state === "ready" ? "OpeningRefundArchivedUnavailable" : "Loading")}</p>
      )}
    </WorkDialog>
  );
}

export function MatchWindows({ opened, onClose, onRetryRefund, ...rest }: Omit<Shared, "onClose" | "bank"> & Readonly<{
  /** Null also when this person may not do it, or no longer. */
  opened: MatchWindow | null;
  onClose: (window: MatchWindow | null) => void;
  onRetryRefund: () => void;
}>) {
  const [reasons, setReasons] = useState<Readonly<Record<string, string>>>({});
  const [files, setFiles] = useState<Readonly<Record<string, StatementFile>>>({});
  if (!opened) return null;
  const { bank } = opened;
  // The window this was drawn for: a save that ends late does not close the one opened since.
  const shared: Shared = { ...rest, bank, onClose: () => onClose(opened) };
  if (opened.kind === "upload")
    return (
      <UploadStatement
        key={bank.id}
        {...shared}
        // A file goes to the bank that the window names, also when another is chosen meanwhile.
        stands={rest.reads.chosen.state !== "ready" || bankOf(rest.reads.chosen)?.id === bank.id}
        file={files[bank.id] ?? NO_FILE}
        onFile={(file) => setFiles((all) => ({ ...all, [bank.id]: file }))}
      />
    );
  const { line } = opened;
  const { _id: id } = line;
  switch (opened.kind) {
    case "match":
      return <MatchOne key={id} {...shared} line={line} found={opened.found} />;
    case "skip":
      return (
        <Skip key={id} {...shared} line={line} reason={reasons[id] ?? ""} onReason={(reason) => setReasons((all) => ({ ...all, [id]: reason }))} />
      );
    case "undo":
      return <Undo key={id} {...shared} line={line} />;
    case "refund":
      return <Refund key={id} {...shared} line={line} onRetry={onRetryRefund} />;
    case "returned":
      return (
        <OpeningRefundReturnDialog
          key={id}
          orgId={shared.orgId}
          line={{ id, description: nameOf(shared.said, line), amountLabel: minorMoney(shared.said, amountOf(bank, line)) }}
          onClose={shared.onClose}
        />
      );
  }
}
