"use client";
import type { ReactNode } from "react";
import { useConvex, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { counted, type Wording } from "@/components/dashboard/showroom/wording";
import { outlineButton, panel } from "@/components/page-kit/styles";
import { draftWords } from "@/components/sales/wizard/draftWords";
import type { WizardData } from "@/components/sales/wizard/types";
import { quietLink } from "@/components/tasks/TaskBoard";
import { WorkDialog } from "@/components/tasks/WorkDialog";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { Moved, Refusal, useAnswer } from "./QuoteDialogs";
import { daysSince } from "./quoteWords";

export type Draft = NonNullable<FunctionReturnType<typeof api.wizardDrafts.getMyDraft>>;
export type Approvals = FunctionReturnType<typeof api.approvals.listMyPendingApprovals>;
export type Approval = Approvals[number];

/** Asked before something this person made is gone. */
export type SaleQuestion = { kind: "draft"; draft: Draft } | { kind: "request"; request: Approval };

function Line({ title, children, actions }: { title: ReactNode; children: ReactNode; actions: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3 [overflow-wrap:anywhere]">
      <div className="min-w-0 flex-[1_1_240px]">
        <p className="font-bold">{title}</p>
        <p className="text-sm text-muted-foreground">{children}</p>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">{actions}</div>
    </div>
  );
}

/** The sale this person started and left. */
export function UnfinishedSale({ draft, wording, price, now, onResume, onAsk }: Readonly<{
  draft: Draft;
  wording: Wording;
  price: (amount: number) => string;
  now: number;
  onResume: (draft: Draft) => void;
  onAsk: (question: SaleQuestion) => void;
}>) {
  const { t } = wording;
  const holds = draftWords(
    {
      paymentType: draft.paymentType,
      wizardData: draft.wizardData as WizardData,
      selectedCustomerId: draft.selectedCustomerId ?? null,
    },
    t,
    price,
  );
  return (
    <section aria-labelledby="quotes-unfinished" className={cn(panel, "px-[18px] py-5 @min-[640px]:px-8")}>
      <h2 id="quotes-unfinished" className="mb-1 font-bold text-(--show-accent-text)">
        {t("QuoUnfinished")}
      </h2>
      <Line
        title={holds.join(" · ")}
        actions={
          <>
            <button type="button" onClick={() => onResume(draft)} className={outlineButton}>
              {t("QuoCarryOn")}
            </button>
            <button type="button" aria-haspopup="dialog" onClick={() => onAsk({ kind: "draft", draft })} className={quietLink}>
              {t("QuoDeleteDraft")}
            </button>
          </>
        }
      >
        {counted(wording, "QuoSaved", daysSince(draft.savedAt, now))}. {t("QuoUnfinishedNote")}.
      </Line>
    </section>
  );
}

/** What this person asked the manager to approve, in the last days. Nothing is shown when nothing was asked. */
export function AskedManager({ orgId, wording, price, onResume, onAsk }: Readonly<{
  orgId: Id<"organizations">;
  wording: Wording;
  price: (amount: number) => string;
  onResume: (request: Approval) => void;
  onAsk: (question: SaleQuestion) => void;
}>) {
  const { t } = wording;
  const requests = useQuery(api.approvals.listMyPendingApprovals, { orgId });
  if (!requests?.length) return null;
  return (
    <section aria-labelledby="quotes-asked" className={cn(panel, "px-[18px] py-5 @min-[640px]:px-8")}>
      <h2 id="quotes-asked" className="mb-2 font-bold text-(--show-accent-text)">
        {t("QuoAskedManager")}
      </h2>
      <ul className="space-y-4">
        {requests.map((request) => {
          const approved = request.status === "APPROVED";
          return (
            <li key={request._id}>
              <Line
                title={
                  <>
                    <bdi>{request.vehicleSummary}</bdi> · {t(approved ? "QuoAskedApproved" : "QuoAskedPending")}
                  </>
                }
                actions={
                  <>
                    {request.wizardSnapshot && (
                      <button
                        type="button"
                        aria-label={`${t("QuoCarryOnDeal")}: ${request.vehicleSummary}`}
                        onClick={() => onResume(request)}
                        className={outlineButton}
                      >
                        {t("QuoCarryOnDeal")}
                      </button>
                    )}
                    {!approved && (
                      <button
                        type="button"
                        aria-haspopup="dialog"
                        aria-label={`${t("QuoWithdraw")}: ${request.vehicleSummary}`}
                        onClick={() => onAsk({ kind: "request", request })}
                        className={quietLink}
                      >
                        {t("QuoWithdraw")}
                      </button>
                    )}
                  </>
                }
              >
                {t("QuoAskedUplift")}: <bdi>{price(request.requestedProfit)}</bdi>
              </Line>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function SaleQuestionDialog({ question, orgId, t, onClose }: Readonly<{
  question: SaleQuestion;
  orgId: Id<"organizations">;
  t: Wording["t"];
  onClose: () => void;
}>) {
  const convex = useConvex();
  const clearDraft = useMutation(api.wizardDrafts.clearDraft);
  const withdraw = useMutation(api.approvals.cancelMyApproval);
  const { refusal, attempt } = useAnswer(t);
  const draft = question.kind === "draft";
  return (
    <WorkDialog
      title={t(draft ? "QuoDeleteTitle" : "QuoWithdrawTitle")}
      about={question.kind === "request" && <p className="font-bold"><bdi>{question.request.vehicleSummary}</bdi></p>}
      note={t(draft ? "QuoDeleteNote" : "QuoWithdrawNote")}
      ok={t(draft ? "QuoDeleteOk" : "QuoWithdraw")}
      onSubmit={() =>
        attempt(async () => {
          if (question.kind === "draft") {
            // Each person has one draft, so a new one takes the place of the one asked about.
            // This answers with the draft the page holds now, which follows the server; it is no fresh read.
            const now = await convex.query(api.wizardDrafts.getMyDraft, { orgId });
            if (now?._id !== question.draft._id || now.savedAt !== question.draft.savedAt) throw new Moved(t("QuoDraftMoved"));
            await clearDraft({ orgId });
          } else await withdraw({ orgId, requestId: question.request._id });
          toast.success(t(draft ? "QuoSaidDeleted" : "QuoSaidWithdrawn"));
        })
      }
      onClose={onClose}
    >
      <Refusal>{refusal}</Refusal>
    </WorkDialog>
  );
}
