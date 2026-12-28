"use client";

import { useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { useOrg } from "@/components/providers/OrgProvider";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { usePermissions } from "@/hooks/use-permissions";
import { mainButton, outlineButton } from "@/components/page-kit/styles";
import { toast } from "@/components/ui/sonner";
import { dateInputToUtcMs } from "@/lib/dateInput";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { BooksWindow, useSameKey, useSend } from "./journal/BooksWindow";
import { Labelled, Refusal, field, quietAction } from "./journal/bits";
import { ReadNow, useReport, type Now } from "./journal/ReadNow";

const REASON_MAX = 500;

export interface ReversibleJournalEntry {
  _id: Id<"journalEntries"> | string;
  category: string;
  status: string;
  accountingEventId?: Id<"accountingEvents"> | string | null;
  accountingDate: number;
  journalNumber: string;
}

type EntryState = Pick<ReversibleJournalEntry, "category" | "status">;

/** A posted manual journal, which is the only kind a person may ask to reverse here. */
export const isPostedManual = (entry: EntryState) => entry.category === "MANUAL" && entry.status === "POSTED";

/** The same entry as it is now. */
function EntryNow({ orgId, id, onRead }: Readonly<{
  orgId: Id<"organizations">;
  id: Id<"journalEntries">;
  onRead: (now: Now<EntryState>) => void;
}>) {
  const read = useQuery(api.accountingLedger.getJournalEntry, { orgId, journalEntryId: id });
  useReport(read && read.entry, onRead);
  return null;
}

/**
 * "Request reversal" for a posted manual journal, shown where its entry is opened in the journal (SCRUM-1057 D4/D8).
 * It opens ManualReversalWindow, which the page holds: a reload of the entry must not throw away what was typed.
 */
export function ManualJournalReversalAction({ entry, onAsk }: Readonly<{
  entry: ReversibleJournalEntry | null | undefined;
  onAsk: (entry: ReversibleJournalEntry) => void;
}>) {
  const { t } = useLanguage();
  const { canManageFinance } = usePermissions();

  if (!entry || !canManageFinance || !isPostedManual(entry)) return null;

  // Posted before manual journals recorded an accounting event: the door refuses it, so say so instead of offering it.
  if (!entry.accountingEventId) {
    return (
      <p data-testid="manual-reversal-legacy-note" className="text-[0.9375rem] text-muted-foreground">
        {t("ManualJournalReversalLegacy")}
      </p>
    );
  }
  return (
    <button type="button" data-testid="request-manual-reversal-btn" className={quietAction} onClick={() => onAsk(entry)}>
      {t("ManualJournalRequestReversal")}
    </button>
  );
}

/**
 * Asks for the reversal. It calls requestManualJournalReversal only; a second finance person approves it on the manual
 * entries' page. The server proves everything (journal is a posted manual journal, period, statement match, one request
 * at a time).
 */
export function ManualReversalWindow({ entry, onClose }: Readonly<{
  /** The entry as it was when the window opened. */
  entry: ReversibleJournalEntry;
  onClose: () => void;
}>) {
  const { activeOrgId } = useOrg();
  const { t } = useLanguage();
  const requestReversal = useMutation(api.manualJournalReversal.requestManualJournalReversal);
  const { busy, refusal, setRefusal, send } = useSend();
  const keyFor = useSameKey();
  const [now, setNow] = useState<Now<EntryState>>();

  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ date?: string; reason?: string }>({});

  function submit() {
    if (!activeOrgId) return;
    const text = reason.trim();
    const next: { date?: string; reason?: string } = {};
    if (!date) next.date = t("ManualJournalReversalDateRequired");
    if (!text || text.length > REASON_MAX) next.reason = t("ManualJournalReversalReasonRequired");
    setErrors(next);
    if (next.date || next.reason) return;
    if (!now || !isPostedManual(now)) return setRefusal(t("JourAskMoved"));
    const reversalDate = dateInputToUtcMs(date);
    void send(
      () =>
        requestReversal({
          orgId: activeOrgId,
          journalEntryId: entry._id as Id<"journalEntries">,
          reversalDate,
          reason: text,
          idempotencyKey: keyFor(JSON.stringify([entry._id, reversalDate, text])),
        }),
      () => {
        toast.success(t("ManualJournalReversalRequested"));
        onClose();
      },
    );
  }

  return (
    <BooksWindow
      title={interpolate(t("JourAskTitle"), { number: `\u2066${entry.journalNumber}\u2069` })}
      note={t("JourAskNote")}
      busy={busy}
      onClose={onClose}
    >
      <Labelled label={t("ManualJournalReversalDate")} hint={t("ManualJournalReversalDateHint")} error={errors.date}>
        {(own) => (
          <input
            {...own}
            type="date"
            data-testid="reversal-date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            className={field}
          />
        )}
      </Labelled>
      <Labelled label={t("ManualJournalReversalReason")} error={errors.reason}>
        {(own) => (
          <textarea
            {...own}
            rows={3}
            dir={reason ? "auto" : undefined}
            data-testid="reversal-reason"
            value={reason}
            placeholder={t("ManualJournalReversalReasonPlaceholder")}
            onChange={(event) => setReason(event.target.value)}
            className={cn(field, "[field-sizing:content] min-h-24")}
          />
        )}
      </Labelled>
      {activeOrgId && (
        <ReadNow><EntryNow orgId={activeOrgId} id={entry._id as Id<"journalEntries">} onRead={setNow} /></ReadNow>
      )}
      <Refusal>{refusal}</Refusal>
      <div className="flex flex-wrap gap-2.5">
        <button type="button" data-testid="submit-reversal-request-btn" disabled={busy || now === undefined} className={cn(mainButton, "disabled:opacity-60")} onClick={submit}>
          {t("ManualJournalSubmitReversalRequest")}
        </button>
        <button type="button" disabled={busy} className={outlineButton} onClick={onClose}>
          {t("ManBack")}
        </button>
      </div>
    </BooksWindow>
  );
}
