"use client";
import { useEffect } from "react";
import { useQuery } from "convex/react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { withValues } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel } from "@/components/page-kit/styles";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { wholeDay } from "../journal/bits";
import { Reading } from "../journal/Reading";
import { useManualJournalLookups } from "../useManualJournalLookups";
import { cannotApprove, DraftLines, type Draft, type Names } from "./entry";

export type AskDraft = (decision: "approve" | "refuse", draft: Draft, names: Names) => void;

/** The entries that wait for a second person. */
export function Drafts({ orgId, onSeen, onAsk }: Readonly<{
  orgId: Id<"organizations">;
  /** What the server last said, for a window that is about to send. */
  onSeen: (drafts: Draft[]) => void;
  onAsk: AskDraft;
}>) {
  const { t } = useLanguage();
  const me = useQuery(api.users.getMe);
  const names = useManualJournalLookups(orgId);
  const drafts = useQuery(api.financialAudit.listPendingManualJournals, { orgId });
  useEffect(() => {
    if (drafts) onSeen(drafts);
  }, [drafts, onSeen]);

  if (drafts === undefined) return <Reading label={t("Loading")} />;
  if (drafts.length === 0) return <p className="px-1 text-muted-foreground">{t("ManNoDrafts")}</p>;
  const first = me && drafts.find((draft) => draft.createdBy !== me._id && !cannotApprove(draft));
  return (
    <div className="space-y-4">
      {drafts.map((draft) => (
        <DraftCard key={draft._id} draft={draft} names={names} me={me?._id} main={draft === first} onAsk={onAsk} />
      ))}
    </div>
  );
}

function DraftCard({ draft, names, me, main, onAsk }: Readonly<{
  draft: Draft;
  names: Names;
  /** Unknown while it is being read: nobody can then be told apart from the writer, so nobody may approve. */
  me: Id<"users"> | undefined;
  /** The first one this person can approve has the coloured button. */
  main: boolean;
  onAsk: AskDraft;
}>) {
  const { t, locale } = useLanguage();
  const own = me === draft.createdBy;
  const blocked = cannotApprove(draft);
  return (
    <article
      data-testid="manual-journal-draft-card"
      data-memo={draft.memo}
      className={cn(panel, "space-y-4 px-[18px] py-[22px] [overflow-wrap:anywhere] @min-[640px]:p-7")}
    >
      <div>
        <h3 className="text-[1.1875rem] font-extrabold leading-snug"><bdi dir="auto">{draft.memo}</bdi></h3>
        <p className="text-muted-foreground">
          {withValues(t("ManWroteIt"), { name: draft.creatorName })}{" · "}
          {draft.accountingDate === undefined
            ? <strong className="font-bold text-(--show-accent-text)">{t("ManNoDate")}</strong>
            : interpolate(t("ManOnDate"), { date: wholeDay(locale, draft.accountingDate) })}
        </p>
      </div>
      <DraftLines draft={draft} names={names} />
      {blocked && (
        <p
          role="status"
          data-testid={blocked === "ManCannotNoDate" ? "manual-journal-draft-undated" : "manual-journal-draft-currency-unrecorded"}
          className="font-semibold"
        >
          {t(blocked)}
        </p>
      )}
      {own && <p className="font-semibold">{t("ManOwnDraft")}</p>}
      <div className="flex flex-wrap gap-2.5">
        <button
          type="button"
          data-testid="approve-draft-btn"
          disabled={own || me === undefined || blocked !== null}
          onClick={() => onAsk("approve", draft, names)}
          className={cn(main ? mainButton : outlineButton, "disabled:opacity-50")}
        >
          {t("ManApprove")}
        </button>
        <button
          type="button"
          data-testid="reject-draft-btn"
          disabled={own}
          onClick={() => onAsk("refuse", draft, names)}
          className={cn(outlineButton, "disabled:opacity-50")}
        >
          {t("ManRefuse")}
        </button>
      </div>
    </article>
  );
}
