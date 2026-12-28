"use client";
import { useEffect } from "react";
import { useQuery } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { withValues } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel } from "@/components/page-kit/styles";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { Fact, wholeDay } from "../journal/bits";
import { Reading } from "../journal/Reading";
import type { Reversal } from "./entry";

export type AskReversal = (decision: "reverse" | "leave", request: Reversal) => void;

/**
 * The requests to reverse a posted entry (SCRUM-1057 D4/D8). Whoever asked cannot approve it; anyone who may be here can
 * leave the entry as it is.
 */
export function Reversals({ orgId, onSeen, onAsk }: Readonly<{
  orgId: Id<"organizations">;
  /** What the server last said, for a window that is about to send. */
  onSeen: (requests: Reversal[]) => void;
  onAsk: AskReversal;
}>) {
  const { t } = useLanguage();
  const me = useQuery(api.users.getMe);
  const requests = useQuery(api.manualJournalReversal.listPendingManualJournalReversals, { orgId });
  useEffect(() => {
    if (requests) onSeen(requests);
  }, [requests, onSeen]);

  if (requests === undefined) {
    return <div data-testid="manual-journal-reversals-loading"><Reading label={t("Loading")} /></div>;
  }
  if (requests.length === 0) return <p className="px-1 text-muted-foreground">{t("NoPendingManualJournalReversals")}</p>;
  const first = me && requests.find((request) => request.requestedBy !== me._id);
  return (
    <div className="space-y-4">
      {requests.map((request) => (
        <ReversalCard key={request.requestId} request={request} me={me?._id} main={request === first} onAsk={onAsk} />
      ))}
    </div>
  );
}

function ReversalCard({ request, me, main, onAsk }: Readonly<{
  request: Reversal;
  /** Unknown while it is being read: nobody can then be told apart from the one who asked, so nobody may approve. */
  me: Id<"users"> | undefined;
  /** The first one this person can approve has the coloured button. */
  main: boolean;
  onAsk: AskReversal;
}>) {
  const { t, locale } = useLanguage();
  const own = me === request.requestedBy;
  return (
    <article
      data-testid="manual-journal-reversal-card"
      className={cn(panel, "space-y-4 px-[18px] py-[22px] [overflow-wrap:anywhere] @min-[640px]:p-7")}
    >
      <div>
        <h3 className="text-[1.1875rem] font-extrabold leading-snug">
          {withValues(t("ManReverseEntry"), { number: request.journalNumber })}
        </h3>
        <p><bdi dir="auto">{request.journalMemo}</bdi></p>
        <p className="text-muted-foreground">{withValues(t("ManAskedIt"), { name: request.requesterName })}</p>
      </div>
      <dl className="flex flex-wrap gap-x-10 gap-y-2">
        <Fact name={t("ManWhy")} className="basis-full"><bdi dir="auto">{request.reason}</bdi></Fact>
        <Fact name={t("ManEntryDate")}>{wholeDay(locale, request.accountingDate)}</Fact>
        <Fact name={t("ManualJournalReversalDate")}>{wholeDay(locale, request.reversalDate)}</Fact>
      </dl>
      {own && <p className="font-semibold">{t("ManualJournalReversalOwnNotice")}</p>}
      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          data-testid="approve-reversal-btn"
          disabled={own || me === undefined}
          onClick={() => onAsk("reverse", request)}
          className={cn(main ? mainButton : outlineButton, "disabled:opacity-50")}
        >
          {t("ManApproveReversal")}
        </button>
        <button type="button" data-testid="dismiss-reversal-btn" onClick={() => onAsk("leave", request)} className={outlineButton}>
          {t("ManualJournalDismissReversal")}
        </button>
      </div>
    </article>
  );
}
