/**
 * The page's windows. They stand apart from what was read, so an answer that changes a list does not take one away.
 * The identity of each correction's command stays here, whichever window is open.
 */
import { useState, type ReactNode } from "react";
import { useAction, useMutation } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { counted } from "@/components/dashboard/showroom/wording";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useCommandIdentity } from "@/hooks/useCommandIdentity";
import { getLocalizedErrorMessage } from "@/lib/errors";
import { Refusal } from "../page/DateField";
import { MinorAmount } from "../page/MoneyLine";
import type { Said } from "../page/said";
import { CorrectCost } from "./CorrectCost";
import { NEW_DRAFT, type ChangeDraft, type Drafts } from "./correction";
import { apart, missingOf, nameOf, whyBlocked, whyFailed } from "./prepaidView";
import { CorrectionFacts, costOf } from "./Requests";
import type { PrepaidReads, Request, Schedule } from "./usePrepaidReads";

type Result = FunctionReturnType<typeof api.prepaidExpenses.runAmortizationNow>;
export type PrepaidWindow = Readonly<
  | { kind: "count" }
  | { kind: "results"; result: Result }
  | { kind: "approve" | "refuse"; request: Request }
  | { kind: "correct"; row: Schedule }
>;
type Shared = Readonly<{ orgId: Id<"organizations">; said: Said; reads: PrepaidReads; onClose: () => void }>;

function Named({ name, children }: Readonly<{ name: string; children: ReactNode }>) {
  return (
    <li className="flex flex-wrap justify-between gap-x-4 [overflow-wrap:anywhere]">
      <bdi className="font-semibold">{name}</bdi>
      <span className="text-muted-foreground">{children}</span>
    </li>
  );
}

function Count({ orgId, said, due, onResult, onClose }: Omit<Shared, "reads"> & Readonly<{
  due: readonly Schedule[];
  /** Not every cost was counted, so what happened to each is shown. */
  onResult: (result: Result) => void;
}>) {
  const { t } = said;
  // As it was opened: counting takes the rows away before the answer closes the window.
  const [checks] = useState(due.length === 0);
  const run = useAction(api.prepaidExpenses.runAmortizationNow);
  const [refusal, setRefusal] = useState<string | null>(null);
  async function count(): Promise<boolean> {
    setRefusal(null);
    let result: Result;
    try {
      result = await run({ orgId });
    } catch (error) {
      setRefusal(getLocalizedErrorMessage(error, t));
      return false;
    }
    if (result.blocked.length > 0 || result.failed.length > 0) {
      onResult(result);
      return true;
    }
    const months = result.posted.reduce((sum, { monthsPosted }) => sum + monthsPosted, 0);
    toast.success(months > 0 ? counted(said, "AheadSaidCounted", months) : t("AheadSaidNothing"));
    return true;
  }
  return (
    <WorkDialog
      title={t(checks ? "AheadCheckTitle" : "AheadCountTitle")}
      note={t("AheadCountNote")}
      ok={t(checks ? "AheadCheckDo" : "AheadCountDo")}
      onSubmit={count}
      onClose={onClose}
    >
      {due.length > 0 ? (
        <ul className="space-y-1.5 sm:col-span-full">
          {due.map((row) => (
            <Named key={row._id} name={nameOf(said, row)}>
              <MinorAmount amount={{ minor: missingOf(row), currency: row.currency }} said={said} />
            </Named>
          ))}
        </ul>
      ) : (
        <p className="sm:col-span-full">{t("AheadCountUnsure")}</p>
      )}
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

function Results({ said, result, onClose }: Pick<Shared, "said" | "onClose"> & Readonly<{ result: Result }>) {
  const { t } = said;
  const part = (title: string, lines: readonly { scheduleId: string; title: string; words: string }[]) =>
    lines.length > 0 && (
      <section>
        <h3 className="mb-1 font-bold">{t(title)}</h3>
        <ul className="space-y-1.5">
          {lines.map(({ scheduleId, title: name, words }) => <Named key={scheduleId} name={name}>{words}</Named>)}
        </ul>
      </section>
    );
  return (
    <WorkDialog title={t("AheadResults")} onClose={onClose}>
      <div className="space-y-4">
        {part("AheadResFailed", result.failed.map((one) => ({ ...one, words: whyFailed(said, one.error) })))}
        {part("AheadResBlocked", result.blocked.map((one) => ({ ...one, words: whyBlocked(said, one.reason) })))}
        {part("AheadResCounted", result.posted.map((one) => ({ ...one, words: counted(said, "AheadSaidCounted", one.monthsPosted) })))}
        {result.upToDateCount > 0 && <p className="text-muted-foreground">{counted(said, "AheadResFine", result.upToDateCount)}</p>}
      </div>
    </WorkDialog>
  );
}

function Decide({ orgId, said, reads, request, approves, me, onClose }: Shared & Readonly<{ request: Request; approves: boolean; me: string | undefined }>) {
  const { t } = said;
  const approve = useMutation(api.prepaidExpenses.approveCorrectionRequest);
  const reject = useMutation(api.prepaidExpenses.rejectCorrectionRequest);
  const [refusal, setRefusal] = useState<string | null>(null);
  const own = request.requestedBy === me;
  const refusing = own ? "AheadTakeBack" : "AheadRefuse";
  async function decide(): Promise<boolean> {
    setRefusal(null);
    if (reads.requests.state !== "ready") {
      setRefusal(t("AheadDecideUnread"));
      return false;
    }
    if (!reads.requests.data.some(({ _id }) => _id === request._id)) {
      setRefusal(t("AheadGone"));
      return false;
    }
    if (approves && own) {
      setRefusal(t("AheadOwn"));
      return false;
    }
    try {
      if (approves) await approve({ orgId, requestId: request._id });
      else await reject({ orgId, requestId: request._id });
    } catch (error) {
      setRefusal(getLocalizedErrorMessage(error, t));
      return false;
    }
    toast.success(t(approves ? "AheadApproved" : own ? "AheadTakenBack" : "AheadRefused"));
    return true;
  }
  return (
    <WorkDialog
      title={t(approves ? "AheadApproveTitle" : `${refusing}Title`)}
      about={<p className="font-semibold">{apart(costOf(said, request))}</p>}
      note={t(approves ? "AheadApproveNote" : "AheadRefuseNote")}
      ok={t(approves ? "AheadApprove" : refusing)}
      onSubmit={decide}
      onClose={onClose}
    >
      <div className="sm:col-span-full"><CorrectionFacts of={request} said={said} /></div>
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}

export function PrepaidWindows({ opened, due, me, isOwner, drafts, onDraft, onResult, onClose, ...rest }: Omit<Shared, "onClose"> & Readonly<{
  opened: PrepaidWindow | null;
  due: readonly Schedule[];
  me: string | undefined;
  isOwner: boolean;
  drafts: Drafts;
  onDraft: (id: string, ...change: Parameters<ChangeDraft>) => void;
  onResult: (from: PrepaidWindow, result: Result) => void;
  onClose: (window: PrepaidWindow | null) => void;
}>) {
  const command = useCommandIdentity();
  const shared = { ...rest, onClose: () => onClose(opened) };
  switch (opened?.kind) {
    case "count":
      return <Count {...shared} due={due} onResult={(result) => onResult(opened, result)} />;
    case "results":
      return <Results said={rest.said} result={opened.result} onClose={shared.onClose} />;
    case "approve":
    case "refuse":
      return <Decide key={opened.request._id} {...shared} request={opened.request} approves={opened.kind === "approve"} me={me} />;
    case "correct": {
      const id = opened.row._id;
      return (
        <CorrectCost
          key={id}
          {...shared}
          row={opened.row}
          isOwner={isOwner}
          draft={drafts[id] ?? NEW_DRAFT}
          onDraft={(change) => onDraft(id, change)}
          command={command}
        />
      );
    }
    default:
      return null;
  }
}
