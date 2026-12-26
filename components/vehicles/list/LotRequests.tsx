import { VehicleIntakeReview } from "@/components/vehicles/VehicleIntakeReview";
import { useState } from "react";
import { useQuery } from "convex/react";
import { Check } from "lucide-react";
import { api } from "@/convex/_generated/api";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel } from "@/components/page-kit/styles";
import { counted } from "@/components/dashboard/showroom/wording";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import {
  ApprovalOwnershipChooser,
  buildOwnershipDecision,
  EMPTY_OWNERSHIP_DRAFT,
  type OwnershipDraft,
} from "@/components/vehicles/ApprovalOwnershipChooser";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { createNeedsOwner, editRequestText, statusRequestText, type RequestText } from "./lotWords";
import type { Answer, LotChanges } from "./useLotChanges";
import type { EditRequest, LotPage, LotRequestsRead, StatusRequest } from "./useLotReads";
import type { LotQueue } from "./useLotQueue";

/** Requests written out on the page. The dialog holds them all. */
const LISTED = 3;

type Waiting = { key: string; at: number; text: RequestText; vin?: string; notes?: string } & (
  | { kind: "status"; request: StatusRequest }
  | { kind: "edit"; request: EditRequest }
);

/** Both kinds of request in one line, the one that has waited longest first. */
export function waitingRequests({ said, access }: LotPage, read: LotRequestsRead | null): Waiting[] {
  if (read?.state !== "ready") return [];
  const statuses = read.data.statuses.map(
    (request): Waiting => ({
      kind: "status",
      key: request._id,
      at: request._creationTime,
      text: statusRequestText(said, request),
      vin: request.vehicle?.vin,
      notes: request.notes,
      request,
    }),
  );
  const edits = read.data.edits.map(
    (request): Waiting => ({
      kind: "edit",
      key: request._id,
      at: request._creationTime,
      text: editRequestText(said, request, access),
      vin: request.vehicle?.vin ?? request.payload?.vin,
      request,
    }),
  );
  return [...statuses, ...edits].sort((a, b) => a.at - b.at);
}

type FailedProps = Readonly<{ t: (key: string) => string; retry: () => void; className?: string }>;

function RequestsFailed({ t, retry, className }: FailedProps) {
  return (
    <div role="alert" className={cn("flex flex-wrap items-center gap-x-4 gap-y-3", className)}>
      <p className="font-bold">{t("LotRequestsFailed")}</p>
      <button type="button" onClick={retry} className={outlineButton}>
        {t("WorkRetry")}
      </button>
    </div>
  );
}

/** What waits for this person's answer, over everything else on the page. Nothing is shown when nothing waits. */
export function LotRequests({ q }: Readonly<{ q: LotQueue }>) {
  const { said } = q.page;
  const { t } = said;
  if (q.requests?.state === "failed")
    return <RequestsFailed t={t} retry={q.requests.retry} className={cn(panel, "px-[18px] py-4 @min-[640px]:px-8")} />;
  const waiting = waitingRequests(q.page, q.requests);
  if (waiting.length === 0) return null;
  // "and 1 more" would take the room of the one it hides.
  const listed = waiting.length === LISTED + 1 ? waiting.length : LISTED;
  return (
    <StatusPanel id="lot-requests" turn={t("LotNeededNow")} sentence={counted(said, "LotRequests", waiting.length)}>
      <p className="-mt-2 mb-4 text-muted-foreground">{t("LotRequestsWhy")}</p>
      <button type="button" aria-haspopup="dialog" onClick={() => q.setDialog({ kind: "approvals" })} className={cn(mainButton, "mb-5")}>
        {t("LotReviewRequests")}
      </button>
      <ul className="-mb-3">
        {waiting.slice(0, listed).map(({ key, text }) => (
          <li key={key} className="border-t py-3 [overflow-wrap:anywhere]">
            <p className="font-bold">{text.line}</p>
            {text.about.map((line) => (
              <p key={line} className="text-[0.9375rem] text-muted-foreground">
                {line}
              </p>
            ))}
          </li>
        ))}
        {waiting.length > listed && (
          <li className="border-t py-3 text-muted-foreground">{counted(said, "LotAndMore", waiting.length - listed)}</li>
        )}
      </ul>
    </StatusPanel>
  );
}

function RequestList({ q, changes }: Readonly<{ q: LotQueue; changes: LotChanges }>) {
  const { orgId, said } = q.page;
  const { t } = said;
  const waiting = waitingRequests(q.page, q.requests);
  const [drafts, setDrafts] = useState<Readonly<Record<string, OwnershipDraft>>>({});
  const asksOwner = waiting.some((one) => one.kind === "edit" && createNeedsOwner(one.request));
  // The banks are offered only where somebody has to say how the car was paid for.
  const bankOptions = useQuery(api.vehicles.listAcquisitionBankOptions, asksOwner ? { orgId, purpose: "EDIT" } : "skip");
  // The list can stop being readable while it is open. Only a list that was read and is empty is all answered.
  if (q.requests?.state === "failed") return <RequestsFailed t={t} retry={q.requests.retry} />;
  if (q.requests?.state === "loading") return <p role="status">{t("Loading")}</p>;
  if (waiting.length === 0) return <p className="font-bold">{t("LotAllAnswered")}</p>;
  return (
    <ul className="-mt-2">
      {waiting.map((one) => {
        const { key, text, vin, notes } = one;
        const needsOwner = one.kind === "edit" && createNeedsOwner(one.request);
        const draft = drafts[key] ?? EMPTY_OWNERSHIP_DRAFT;
        const decision = needsOwner ? buildOwnershipDecision(draft) : null;
        async function answer(status: Answer) {
          // Who owns the car goes with an approval only. A refusal needs no such answer.
          await (one.kind === "status"
            ? changes.answerStatus(one.request, status)
            : changes.answerEdit(one.request, status, status === "APPROVED" ? (decision ?? undefined) : undefined));
        }
        return (
          <li key={key} className="border-b py-5 last:border-b-0">
            <p className="font-bold">{text.line}</p>
            {text.about.map((line) => (
              <p key={line} className="text-muted-foreground">
                {line}
              </p>
            ))}
            {vin && <p className="text-[0.9375rem] text-muted-foreground">{interpolate(t("LotVin"), { vin: `\u2068${vin}\u2069` })}</p>}
            {notes && (
              <p dir="auto" className="mt-2 rounded-xl bg-(--show-panel) px-3.5 py-2">
                {notes}
              </p>
            )}
            {one.kind === "edit" && one.request.intake?.length ? <VehicleIntakeReview items={one.request.intake} /> : null}
            {needsOwner && (
              <ApprovalOwnershipChooser
                orgId={orgId}
                bankOptions={bankOptions}
                idPrefix={`own-${key}`}
                draft={draft}
                onChange={(next) => setDrafts((all) => ({ ...all, [key]: next }))}
                t={t}
              />
            )}
            <div className="mt-3 flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={changes.answering || (needsOwner && !decision)}
                aria-label={interpolate(t("LotApproveThis"), { request: text.line })}
                onClick={() => answer("APPROVED")}
                className={cn(outlineButton, "gap-2 border-foreground disabled:opacity-60")}
              >
                <Check aria-hidden strokeWidth={3} className="size-4" />
                {t("LotApprove")}
              </button>
              <button
                type="button"
                disabled={changes.answering}
                aria-label={interpolate(t("LotRejectThis"), { request: text.line })}
                onClick={() => answer("REJECTED")}
                className={cn(outlineButton, "disabled:opacity-60")}
              >
                {t("LotReject")}
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** Every waiting request with its answer. Answered ones leave the list by themselves. */
export function ApprovalsDialog({ q, changes, onClose }: Readonly<{ q: LotQueue; changes: LotChanges; onClose: () => void }>) {
  const { t } = q.page.said;
  return (
    <WorkDialog title={t("LotRequestsTitle")} note={t("LotRequestsWhy")} onClose={onClose}>
      <LoadBoundary failed={t("LotBanksFailed")}>
        <RequestList q={q} changes={changes} />
      </LoadBoundary>
    </WorkDialog>
  );
}
