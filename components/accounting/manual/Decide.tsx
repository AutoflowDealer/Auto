"use client";
import { useState, type ReactNode } from "react";
import { useMutation, useQuery } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { toast } from "@/components/ui/sonner";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { BooksWindow, useSend } from "../journal/BooksWindow";
import { field, Labelled, Refusal, wholeDay } from "../journal/bits";
import { ReadNow, useReport, type Now } from "../journal/ReadNow";
import { cannotApprove, draftContent, DraftLines, reversalContent, type Draft, type Names, type Reversal } from "./entry";

/** What a person is about to decide, as it was when the window opened. */
export type Deciding =
  | Readonly<{ decision: "approve" | "refuse"; draft: Draft; names: Names }>
  | Readonly<{ decision: "reverse" | "leave"; request: Reversal }>;

type WindowOver<Subject> = Readonly<Subject & { orgId: Id<"organizations">; onClose: () => void }>;
type OverDraft = WindowOver<{ draft: Draft; names: Names }>;
type OverRequest = WindowOver<{ request: Reversal }>;

/** The same entry as it waits now. */
function DraftNow({ orgId, id, onRead }: Readonly<{ orgId: Id<"organizations">; id: Draft["_id"]; onRead: (now: Now<Draft>) => void }>) {
  const drafts = useQuery(api.financialAudit.listPendingManualJournals, { orgId });
  useReport(drafts && (drafts.find((draft) => draft._id === id) ?? null), onRead);
  return null;
}

/** The same request as it waits now. */
function RequestNow({ orgId, id, onRead }: Readonly<{ orgId: Id<"organizations">; id: Reversal["requestId"]; onRead: (now: Now<Reversal>) => void }>) {
  const requests = useQuery(api.manualJournalReversal.listPendingManualJournalReversals, { orgId });
  useReport(requests && (requests.find((request) => request.requestId === id) ?? null), onRead);
  return null;
}

/** The window's two buttons, and over them why nothing was sent or what the server refused. */
function Actions({ label, ready, busy, refusal, onSend, onClose }: Readonly<{
  label: string;
  /** There is a good read of what is decided. */
  ready: boolean;
  busy: boolean;
  refusal: string | null;
  onSend: () => void;
  onClose: () => void;
}>) {
  const { t } = useLanguage();
  return (
    <>
      <Refusal>{refusal}</Refusal>
      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          data-testid="decide-btn"
          disabled={busy || !ready}
          // The second press of a double click began on the button that opened this window.
          onClick={({ detail }) => detail < 2 && onSend()}
          className={cn(mainButton, "disabled:opacity-60")}
        >
          {label}
        </button>
        <button type="button" disabled={busy} onClick={onClose} className={cn(outlineButton, "disabled:opacity-60")}>
          {t("ManBack")}
        </button>
      </div>
    </>
  );
}

/** What the entry was called by whoever wrote it. */
const Memo = ({ children }: Readonly<{ children: ReactNode }>) => (
  <p className="text-[1.0625rem] font-extrabold"><bdi dir="auto">{children}</bdi></p>
);

const apart = (number: string) => ({ number: `\u2066${number}\u2069` });

export function ApproveDraft({ orgId, draft, names, onClose }: OverDraft) {
  const { t, locale } = useLanguage();
  const approve = useMutation(api.financialAudit.approveManualJournal);
  const { busy, refusal, setRefusal, send } = useSend();
  const [now, setNow] = useState<Now<Draft>>();
  function submit() {
    if (!now || cannotApprove(now) || draftContent(now) !== draftContent(draft)) return setRefusal(t("ManMoved"));
    void send(
      () => approve({ orgId, draftId: draft._id }),
      () => {
        toast.success(t("ManApproved"));
        onClose();
      },
    );
  }
  return (
    <BooksWindow
      wide
      title={t("ManApproveTitle")}
      note={draft.accountingDate !== undefined && interpolate(t("ManApproveNote"), { date: wholeDay(locale, draft.accountingDate) })}
      busy={busy}
      onClose={onClose}
    >
      <Memo>{draft.memo}</Memo>
      <DraftLines draft={draft} names={names} />
      <ReadNow><DraftNow orgId={orgId} id={draft._id} onRead={setNow} /></ReadNow>
      <Actions label={t("ManApprove")} ready={now !== undefined} busy={busy} refusal={refusal} onSend={submit} onClose={onClose} />
    </BooksWindow>
  );
}

export function RefuseDraft({ orgId, draft, names, onClose }: OverDraft) {
  const { t } = useLanguage();
  const reject = useMutation(api.financialAudit.rejectManualJournal);
  const { busy, refusal, setRefusal, send } = useSend();
  const [now, setNow] = useState<Now<Draft>>();
  const [reason, setReason] = useState("");
  const [asked, setAsked] = useState(false);
  const missing = !reason.trim();
  function submit() {
    setAsked(true);
    if (missing) return;
    if (!now || draftContent(now) !== draftContent(draft)) return setRefusal(t("ManMoved"));
    void send(
      () => reject({ orgId, draftId: draft._id, rejectionReason: reason }),
      () => {
        toast.success(t("ManRefused"));
        onClose();
      },
    );
  }
  return (
    <BooksWindow wide title={t("ManRefuseTitle")} note={t("ManRefuseNote")} busy={busy} onClose={onClose}>
      <Memo>{draft.memo}</Memo>
      <DraftLines draft={draft} names={names} />
      <Labelled label={t("ManRefuseWhy")} hint={t("ManRefuseWhyHint")} error={asked && missing ? t("ManRefuseWhyMissing") : null}>
        {(own) => (
          <textarea
            {...own}
            rows={3}
            dir={reason ? "auto" : undefined}
            data-testid="refuse-why"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            className={cn(field, "[field-sizing:content] min-h-24")}
          />
        )}
      </Labelled>
      <ReadNow><DraftNow orgId={orgId} id={draft._id} onRead={setNow} /></ReadNow>
      <Actions label={t("ManRefuse")} ready={now !== undefined} busy={busy} refusal={refusal} onSend={submit} onClose={onClose} />
    </BooksWindow>
  );
}

export function ApproveReversal({ orgId, request, onClose }: OverRequest) {
  const { t, locale } = useLanguage();
  const approve = useMutation(api.manualJournalReversal.approveManualJournalReversal);
  const { busy, refusal, setRefusal, send } = useSend();
  const [now, setNow] = useState<Now<Reversal>>();
  function submit() {
    if (!now || reversalContent(now) !== reversalContent(request)) return setRefusal(t("ManMoved"));
    void send(
      () => approve({ orgId, requestId: request.requestId }),
      () => {
        toast.success(t("ManualJournalReversalApproved"));
        onClose();
      },
    );
  }
  return (
    <BooksWindow
      title={interpolate(t("ManReverseTitle"), apart(request.journalNumber))}
      note={interpolate(t("ManReverseNote"), { date: wholeDay(locale, request.reversalDate) })}
      busy={busy}
      onClose={onClose}
    >
      <Memo>{request.journalMemo}</Memo>
      <ReadNow><RequestNow orgId={orgId} id={request.requestId} onRead={setNow} /></ReadNow>
      <Actions label={t("ManReverse")} ready={now !== undefined} busy={busy} refusal={refusal} onSend={submit} onClose={onClose} />
    </BooksWindow>
  );
}

export function LeaveEntry({ orgId, request, onClose }: OverRequest) {
  const { t } = useLanguage();
  const dismiss = useMutation(api.manualJournalReversal.dismissManualJournalReversal);
  const { busy, refusal, setRefusal, send } = useSend();
  const [now, setNow] = useState<Now<Reversal>>();
  function submit() {
    if (!now) return setRefusal(t("ManMoved"));
    void send(
      () => dismiss({ orgId, requestId: request.requestId }),
      () => {
        toast.success(t("ManualJournalReversalDismissed"));
        onClose();
      },
    );
  }
  return (
    <BooksWindow
      title={interpolate(t("ManLeaveTitle"), apart(request.journalNumber))}
      note={t("ManLeaveNote")}
      busy={busy}
      onClose={onClose}
    >
      <Memo>{request.journalMemo}</Memo>
      <ReadNow><RequestNow orgId={orgId} id={request.requestId} onRead={setNow} /></ReadNow>
      <Actions label={t("ManLeaveIt")} ready={now !== undefined} busy={busy} refusal={refusal} onSend={submit} onClose={onClose} />
    </BooksWindow>
  );
}
