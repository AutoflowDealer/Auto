"use client";
import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useOrg } from "@/components/providers/OrgProvider";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { PageFrame, PageHead } from "@/components/page-kit/PageFrame";
import { outlineButton, panel } from "@/components/page-kit/styles";
import type { Id } from "@/convex/_generated/dataModel";
import { usePermissions } from "@/hooks/use-permissions";
import { cn } from "@/lib/utils";
import { accountingHref } from "../accountingParts";
import { BackToAccounting, quietAction } from "../journal/bits";
import { Reading } from "../journal/Reading";
import { ManualJournalCreateDialog } from "../ManualJournalCreateDialog";
import { ApproveDraft, ApproveReversal, LeaveEntry, RefuseDraft, type Deciding } from "./Decide";
import { Drafts } from "./Drafts";
import type { Draft, Reversal } from "./entry";
import { Reversals } from "./Reversals";
import { Waiting } from "./Waiting";

/** The manual entries: what waits for a decision, whose turn it is, and a way to write one. */
export function ManualPage() {
  const { activeOrgId } = useOrg();
  return activeOrgId ? <Manual key={activeOrgId} orgId={activeOrgId} /> : null;
}

function Manual({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t, locale } = useLanguage();
  const { isLoading, canManageFinance } = usePermissions();
  const allowed = !isLoading && canManageFinance;
  const [writing, setWriting] = useState(false);
  return (
    <PageFrame className="space-y-7">
      <div className="space-y-5">
        <BackToAccounting orgId={orgId} said={{ t, locale }} />
        <PageHead
          title={t("Books_manual")}
          note={t("Books_manual_hint")}
          action={
            allowed && (
              <button type="button" data-testid="new-manual-journal-btn" onClick={() => setWriting(true)} className={outlineButton}>
                {t("ManWrite")}
              </button>
            )
          }
        />
      </div>
      {isLoading && <Reading label={t("Loading")} />}
      {!isLoading && !canManageFinance && (
        <div className={cn(panel, "px-[18px] py-[22px] @min-[640px]:p-8")}>
          <p className="text-[1.1875rem] font-extrabold leading-snug">{t("ManNotYours")}</p>
          <p className="mt-1">{t("ManNotYoursNote")}</p>
        </div>
      )}
      {allowed && <Lists orgId={orgId} />}
      {allowed && writing && <ManualJournalCreateDialog orgId={orgId} onClose={() => setWriting(false)} />}
    </PageFrame>
  );
}

const heading = "px-1 text-[1.3125rem] font-extrabold";

function Lists({ orgId }: Readonly<{ orgId: Id<"organizations"> }>) {
  const { t } = useLanguage();
  // The window is held here, over the lists that may reload: that must not throw away what was typed in it.
  const [deciding, setDeciding] = useState<Deciding | null>(null);
  const drafts = useRef<Draft[]>([]);
  const requests = useRef<Reversal[]>([]);
  const seenDrafts = useCallback((read: Draft[]) => void (drafts.current = read), []);
  const seenRequests = useCallback((read: Reversal[]) => void (requests.current = read), []);
  return (
    // Marked around what was read: the role audit must not accept the title as the page.
    <div data-accounting-page="manual" className="space-y-9">
      <LoadBoundary failed={t("ManUnread")}>
        <Waiting orgId={orgId} />
      </LoadBoundary>
      <section aria-labelledby="manual-drafts" className="space-y-3">
        <h2 id="manual-drafts" className={heading}>{t("ManDrafts")}</h2>
        <LoadBoundary failed={t("ManDraftsUnread")}>
          <Drafts orgId={orgId} onSeen={seenDrafts} onAsk={(decision, draft, names) => setDeciding({ decision, draft, names })} />
        </LoadBoundary>
      </section>
      <section aria-labelledby="manual-reversals" data-testid="manual-journal-reversals-section" className="space-y-3">
        <h2 id="manual-reversals" className={heading}>{t("PendingManualJournalReversals")}</h2>
        <LoadBoundary failed={t("ManReversalsUnread")}>
          <Reversals orgId={orgId} onSeen={seenRequests} onAsk={(decision, request) => setDeciding({ decision, request })} />
        </LoadBoundary>
      </section>
      <Link prefetch={false} href={accountingHref(orgId, "journal")} className={quietAction}>{t("ManJournalLink")}</Link>
      {deciding && (
        <DecisionWindow
          orgId={orgId}
          deciding={deciding}
          draftNow={(id) => drafts.current.find((draft) => draft._id === id)}
          requestNow={(id) => requests.current.find((request) => request.requestId === id)}
          onClose={() => setDeciding(null)}
        />
      )}
    </div>
  );
}

function DecisionWindow({ orgId, deciding, draftNow, requestNow, onClose }: Readonly<{
  orgId: Id<"organizations">;
  deciding: Deciding;
  draftNow: (id: Draft["_id"]) => Draft | undefined;
  requestNow: (id: Reversal["requestId"]) => Reversal | undefined;
  onClose: () => void;
}>) {
  if (deciding.decision === "approve" || deciding.decision === "refuse") {
    const { draft, names } = deciding;
    const Decide = deciding.decision === "approve" ? ApproveDraft : RefuseDraft;
    return <Decide orgId={orgId} draft={draft} names={names} latest={() => draftNow(draft._id)} onClose={onClose} />;
  }
  const { request } = deciding;
  const Decide = deciding.decision === "reverse" ? ApproveReversal : LeaveEntry;
  return <Decide orgId={orgId} request={request} latest={() => requestNow(request.requestId)} onClose={onClose} />;
}
