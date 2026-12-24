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
/** Load More's place in the focus order: after every reply. */
const LOAD_MORE = "load-more";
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
  const focusedId = useRef<string | null>(null);
  const previousIds = useRef<string[]>([]);

  // A reply that leaves the list, or Load More after the last page, takes the focus with it. Move
  // the focus to the next reply that is still listed, else to the one now after the nearest earlier
  // reply (at most the last), else to the region.
  useEffect(() => {
    const before = previousIds.current;
    const ids: string[] = results.map((reply) => reply._id);
    const shown = status === "Exhausted" ? ids : [...ids, LOAD_MORE];
    previousIds.current = shown;
    const gone = focusedId.current;
    if (!gone || shown.includes(gone)) return;
    focusedId.current = null;
    if (document.activeElement !== document.body) return;
    const at = before.indexOf(gone);
    const next = before.slice(at + 1).find((id) => ids.includes(id));
    const afterEarlier = Math.max(-1, ...before.slice(0, at).map((id) => ids.indexOf(id))) + 1;
    const card = listRef.current?.children[next ? ids.indexOf(next) : Math.min(afterEarlier, ids.length - 1)];
    (card instanceof HTMLElement ? card : regionRef.current)?.focus();
  }, [results, status]);

  function forgetFocus() {
    // Focus given up on purpose. Switching windows blurs too, but keeps the active element.
    if (document.activeElement === document.body) focusedId.current = null;
  }

  async function rate(id: ShadowReply["_id"], verdict: ShadowVerdict) {
    try {
      await saveVerdict({ replyId: id, verdict });
      toast.success(t("AiAdminShadowRated"));
    } catch (error: unknown) {
      // A coded refusal in the user's language, else this screen's own text: never server English.
      toast.error(getCodedErrorMessage(error, t) ?? t("AiAdminShadowRateFailed"));
    }
  }

  if (status === "LoadingFirstPage") return <LoadingReplies />;

  return (
    <div ref={regionRef} tabIndex={-1} className={`space-y-4 rounded-xl ${FOCUS_RING}`}>
      {results.length > 0 ? (
        <ul ref={listRef} className="space-y-4">
          {results.map((reply) => (
            <li
              key={reply._id}
              tabIndex={-1}
              className={`rounded-xl border border-border bg-card shadow-sm ${FOCUS_RING}`}
              onFocus={() => { focusedId.current = reply._id; }}
              onBlur={forgetFocus}
            >
              <LeadShadowReplyCard reply={reply} onRate={(verdict) => rate(reply._id, verdict)} />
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
        <Button
          variant="outline"
          aria-busy={status === "LoadingMore"}
          onFocus={() => { focusedId.current = LOAD_MORE; }}
          onBlur={forgetFocus}
          onClick={() => loadMore(PAGE_SIZE)}
        >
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
