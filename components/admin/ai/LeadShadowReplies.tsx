"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, usePaginatedQuery } from "convex/react";
import { Inbox, Loader2 } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { LeadShadowReplyCard } from "@/components/admin/ai/LeadShadowReplyCard";
import { VERDICT_ORDER, VERDICTS, type ShadowReply, type ShadowVerdict } from "@/components/admin/ai/leadShadowLabels";
import { EmptyState, SectionCard } from "@/components/admin/ui";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/sonner";
import { getCodedErrorMessage } from "@/lib/errors";

const PAGE_SIZE = 20;
const FILTERS = ["unrated", "all", ...VERDICT_ORDER] as const;
type Filter = (typeof FILTERS)[number];
type OrgProps = Readonly<{ orgId: Id<"organizations"> }>;

const FOCUS_RING = "outline-none focus-visible:ring-2 focus-visible:ring-ring";

function LoadingReplies() {
  const { t } = useLanguage();
  return (
    <output aria-busy="true" className="flex items-center gap-2 p-5 text-sm text-muted-foreground">
      <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden="true" />
      {t("AiAdminLoading")}
    </output>
  );
}

/** An empty "to rate" list means two things, so this asks whether the dealership has any reply at all. */
function NothingToRate({ orgId }: OrgProps) {
  const { t } = useLanguage();
  const { results, status } = usePaginatedQuery(api.aiAdmin.listLeadAgentShadowReplies, { orgId }, { initialNumItems: 1 });
  if (status === "LoadingFirstPage") return <LoadingReplies />;
  if (results.length === 0 && status === "Exhausted") return <NoRepliesYet />;
  return <EmptyState icon={Inbox} title={t("AiAdminShadowNoneWaiting")} description={t("AiAdminShadowNoneWaitingHint")} />;
}

function NoRepliesYet() {
  const { t } = useLanguage();
  return <EmptyState icon={Inbox} title={t("AiAdminShadowNoneYet")} description={t("AiAdminShadowNoneYetHint")} />;
}

function EmptyList({ orgId, filter }: OrgProps & Readonly<{ filter: Filter }>) {
  const { t } = useLanguage();
  if (filter === "unrated") return <NothingToRate orgId={orgId} />;
  if (filter === "all") return <NoRepliesYet />;
  return (
    <EmptyState
      icon={Inbox}
      title={t(VERDICTS[filter].none)}
      description={filter === "wrong_fact" ? t("AiAdminShadowNoneProvesNothing") : undefined}
    />
  );
}

/**
 * One filter's replies, newest first. The list is live: a reply that no longer matches the filter
 * leaves it as soon as the rating is saved. A failed read throws to the boundary around it.
 */
function ReplyList({ orgId, filter }: OrgProps & Readonly<{ filter: Filter }>) {
  const { t } = useLanguage();
  const { results, status, loadMore } = usePaginatedQuery(
    api.aiAdmin.listLeadAgentShadowReplies,
    filter === "all" ? { orgId } : { orgId, filter },
    { initialNumItems: PAGE_SIZE }
  );
  const saveVerdict = useMutation(api.aiAdmin.rateLeadAgentShadowReply);
  const regionRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  /** Each rated reply still listed, with its place in the list. */
  const rated = useRef(new Map<ShadowReply["_id"], number>());

  // When a rated reply leaves, the button that held the focus leaves with it. Move the focus to
  // the reply now in its place, unless the person has already moved it somewhere else.
  useEffect(() => {
    const left: number[] = [];
    for (const [id, place] of rated.current) {
      const now = results.findIndex((reply) => reply._id === id);
      if (now === -1) {
        rated.current.delete(id);
        left.push(place);
      } else {
        rated.current.set(id, now);
      }
    }
    if (left.length === 0 || document.activeElement !== document.body) return;
    const cards = listRef.current?.children;
    const next = cards?.[Math.min(...left, cards.length - 1)] ?? regionRef.current;
    if (next instanceof HTMLElement) next.focus();
  }, [results]);

  async function rate(id: ShadowReply["_id"], index: number, verdict: ShadowVerdict) {
    rated.current.set(id, index);
    try {
      await saveVerdict({ replyId: id, verdict });
      toast.success(t("AiAdminShadowRated"));
    } catch (error: unknown) {
      rated.current.delete(id);
      // A coded refusal in the user's language, else this screen's own text: never server English.
      toast.error(getCodedErrorMessage(error, t) ?? t("AiAdminShadowRateFailed"));
    }
  }

  if (status === "LoadingFirstPage") return <LoadingReplies />;

  return (
    <div ref={regionRef} tabIndex={-1} className={`space-y-4 rounded-xl ${FOCUS_RING}`}>
      {results.length > 0 ? (
        <ul ref={listRef} className="space-y-4">
          {results.map((reply, index) => (
            <li
              key={reply._id}
              tabIndex={-1}
              className={`rounded-xl border border-border bg-card shadow-sm ${FOCUS_RING}`}
            >
              <LeadShadowReplyCard reply={reply} onRate={(verdict) => rate(reply._id, index, verdict)} />
            </li>
          ))}
        </ul>
      ) : (
        <div className="rounded-xl border border-border bg-card">
          {/* A page can come back empty before the end; only the end proves the list is empty. */}
          {status === "Exhausted" ? (
            <EmptyList orgId={orgId} filter={filter} />
          ) : (
            <p className="p-5 text-sm text-muted-foreground">{t("AiAdminShadowNoneLoaded")}</p>
          )}
        </div>
      )}
      {status !== "Exhausted" && (
        <Button variant="outline" aria-busy={status === "LoadingMore"} onClick={() => loadMore(PAGE_SIZE)}>
          {t(status === "LoadingMore" ? "Loading" : "LoadMore")}
        </Button>
      )}
    </div>
  );
}

function RatingGuide() {
  const { t } = useLanguage();
  return (
    <SectionCard bodyClassName="space-y-3 text-sm">
      <dl className="grid gap-3 sm:grid-cols-3 sm:gap-5">
        {VERDICT_ORDER.map((verdict) => (
          <div key={verdict}>
            <dt className="font-semibold text-foreground">{t(VERDICTS[verdict].label)}</dt>
            <dd className="text-muted-foreground">{t(VERDICTS[verdict].meaning)}</dd>
          </div>
        ))}
      </dl>
      <p className="border-t border-border pt-3 text-muted-foreground">
        {t("AiAdminShadowMessageNote")}{" "}
        <Link href="/admin/users" className="text-primary underline-offset-2 hover:underline">
          {t("AiAdminShadowOpenUsers")}
        </Link>
      </p>
    </SectionCard>
  );
}

/** SCRUM-1181: a super admin rates one dealership's shadow replies. The server owns every rule. */
export function LeadShadowReplies({ orgId }: OrgProps) {
  const { t } = useLanguage();
  const [filter, setFilter] = useState<Filter>("unrated");
  const [attempt, setAttempt] = useState(0);

  function filterLabel(value: Filter): string {
    if (value === "unrated") return t("AiAdminShadowFilterUnrated");
    return value === "all" ? t("All") : t(VERDICTS[value].label);
  }

  return (
    <div className="space-y-4">
      <RatingGuide />
      <div role="group" aria-label={t("AiAdminShadowFilterLabel")} className="flex flex-wrap gap-2">
        {FILTERS.map((value) => (
          <Button
            key={value}
            size="sm"
            variant={value === filter ? "default" : "outline"}
            aria-pressed={value === filter}
            onClick={() => setFilter(value)}
          >
            {filterLabel(value)}
          </Button>
        ))}
      </div>
      <MoneySurfaceErrorBoundary
        key={`${filter}:${attempt}`}
        fallback={
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-5 text-sm"
          >
            {t("AiAdminShadowLoadFailed")}
            <Button variant="outline" onClick={() => setAttempt(attempt + 1)}>
              {t("QueueRetry")}
            </Button>
          </div>
        }
      >
        <ReplyList orgId={orgId} filter={filter} />
      </MoneySurfaceErrorBoundary>
    </div>
  );
}
