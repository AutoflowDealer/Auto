"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useMutation, usePaginatedQuery, useQuery } from "convex/react";
import { Inbox, Loader2 } from "lucide-react";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { MoneySurfaceErrorBoundary } from "@/components/accounting/MoneySurfaceErrorBoundary";
import { LeadShadowReplyCard } from "@/components/admin/ai/LeadShadowReplyCard";
import { LeadReviewAccess, ReviewAccessLoadError } from "@/components/admin/ai/LeadReviewAccess";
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
function ReplyList({ orgId, filter, accessUntil }: OrgProps & Readonly<{ filter: Filter; accessUntil?: number }>) {
  const { t } = useLanguage();
  const showOriginal = accessUntil !== undefined;
  const { results, status, loadMore } = usePaginatedQuery(
    api.aiAdmin.listLeadAgentShadowReplies,
    { orgId, filter: filter === "all" ? undefined : filter, ...(showOriginal && { includeOriginalMessages: true }) },
    { initialNumItems: PAGE_SIZE }
  );
  const saveVerdict = useMutation(api.aiAdmin.rateLeadAgentShadowReply);
  const regionRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const focusedId = useRef<string | null>(null);
  const previousIds = useRef<string[]>([]);
  const customers = new Map<string, ShadowReply[]>();
  for (const reply of results) {
    const key = reply.customerKey ?? reply._id;
    const thread = customers.get(key);
    if (thread) thread.push(reply);
    else customers.set(key, [reply]);
  }

  // A reply that leaves the list, or Load More after the last page, takes the focus with it. Move
  // the focus to the next reply that is still listed, else to the one now after the nearest earlier
  // reply (at most the last), else to the region.
  useEffect(() => {
    const before = previousIds.current;
    const cards = Array.from(listRef.current?.querySelectorAll<HTMLElement>("[data-reply-id]") ?? []);
    const ids = cards.map((card) => card.dataset.replyId ?? "");
    const shown = status === "Exhausted" ? ids : [...ids, LOAD_MORE];
    previousIds.current = shown;
    const gone = focusedId.current;
    if (!gone || shown.includes(gone)) return;
    focusedId.current = null;
    if (document.activeElement !== document.body) return;
    const at = before.indexOf(gone);
    const next = gone === LOAD_MORE
      ? ids.find((id) => !before.includes(id))
      : before.slice(at + 1).find((id) => ids.includes(id));
    const afterEarlier = Math.max(-1, ...before.slice(0, at).map((id) => ids.indexOf(id))) + 1;
    const card = cards[next ? ids.indexOf(next) : Math.min(afterEarlier, ids.length - 1)];
    (card ?? regionRef.current)?.focus();
  }, [results, status]);

  function forgetFocus() {
    // Focus given up on purpose. Switching windows blurs too, but keeps the active element.
    if (document.activeElement === document.body) focusedId.current = null;
  }

  async function rate(id: ShadowReply["_id"], verdict: ShadowVerdict, correctionText?: string) {
    try {
      await saveVerdict({ replyId: id, verdict, ...(correctionText !== undefined && { correctionText }) });
      toast.success(t("AiAdminShadowRated"));
      return true;
    } catch (error: unknown) {
      // A coded refusal in the user's language, else this screen's own text: never server English.
      toast.error(getCodedErrorMessage(error, t) ?? t("AiAdminShadowRateFailed"));
      return false;
    }
  }

  if (status === "LoadingFirstPage") return <LoadingReplies />;

  return (
    <div ref={regionRef} tabIndex={-1} className={`space-y-4 rounded-xl ${FOCUS_RING}`}>
      {results.length > 0 ? (
        <ul ref={listRef} className="space-y-4">
          {[...customers.entries()].map(([customerKey, replies]) => (
            <li key={customerKey} className="min-w-0 rounded-xl border border-border bg-card shadow-sm">
              <h2 className="break-words px-4 pt-4 font-semibold text-foreground sm:px-5">
                <bdi>{replies[0]?.customerName || t("AiAdminShadowNoName")}</bdi>
              </h2>
              <ul className="divide-y divide-border">
                {replies.map((reply) => (
                  <li
                    key={reply._id}
                    data-reply-id={reply._id}
                    tabIndex={-1}
                    className={FOCUS_RING}
                    onFocus={() => { focusedId.current = reply._id; }}
                    onBlur={forgetFocus}
                  >
                    <LeadShadowReplyCard
                      key={reply.originalMessage === undefined ? "restricted" : accessUntil ?? "restricted"}
                      reply={reply}
                      showOriginal={showOriginal}
                      onRate={(verdict, correctionText) => rate(reply._id, verdict, correctionText)}
                    />
                  </li>
                ))}
              </ul>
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
    </SectionCard>
  );
}

/** Keep the original elapsed duration even if the browser's wall clock moves backwards. */
function createReviewClock(expiresAt: number | undefined) {
  let stopped = false;
  let elapsedDeadline: number | undefined;
  const getSnapshot = () => !stopped && expiresAt !== undefined && Date.now() < expiresAt &&
    (elapsedDeadline === undefined || performance.now() < elapsedDeadline);

  function subscribe(refresh: () => void) {
    if (expiresAt === undefined) return () => {};
    elapsedDeadline ??= performance.now() + Math.max(0, expiresAt - Date.now());
    const timeout = setTimeout(() => {
      stopped = true;
      refresh();
    }, Math.max(0, elapsedDeadline - performance.now()));
    const recheck = () => {
      if (!getSnapshot()) stopped = true;
      refresh();
    };
    document.addEventListener("visibilitychange", recheck);
    window.addEventListener("focus", recheck);
    window.addEventListener("pageshow", recheck);
    return () => {
      clearTimeout(timeout);
      document.removeEventListener("visibilitychange", recheck);
      window.removeEventListener("focus", recheck);
      window.removeEventListener("pageshow", recheck);
    };
  }

  return { subscribe, getSnapshot };
}

function useLiveReviewDeadline(expiresAt: number | undefined): boolean {
  const clock = useMemo(() => createReviewClock(expiresAt), [expiresAt]);
  return useSyncExternalStore(clock.subscribe, clock.getSnapshot, () => false);
}

function ReviewAccessState({ orgId, children }: OrgProps & Readonly<{ children: (accessUntil?: number) => ReactNode }>) {
  const access = useQuery(api.adminImpersonation.getMyActiveImpersonation, { orgId });
  const [endedAt, setEndedAt] = useState<number>();
  const expiresAt = access?.expiresAt;
  const deadlineOpen = useLiveReviewDeadline(expiresAt);
  const accessUntil = deadlineOpen && expiresAt !== endedAt ? expiresAt : undefined;

  return (
    <>
      <LeadReviewAccess
        orgId={orgId}
        active={accessUntil !== undefined}
        loading={access === undefined}
        onEnded={() => setEndedAt(expiresAt)}
      />
      {children(accessUntil)}
    </>
  );
}

/** SCRUM-1181: a super admin rates one dealership's shadow replies. The server owns every rule. */
export function LeadShadowReplies({ orgId }: OrgProps) {
  const { t } = useLanguage();
  const [filter, setFilter] = useState<Filter>("unrated");
  const [attempt, setAttempt] = useState(0);
  const [accessAttempt, setAccessAttempt] = useState(0);

  function filterLabel(value: Filter): string {
    if (value === "unrated") return t("AiAdminShadowFilterUnrated");
    return value === "all" ? t("All") : t(VERDICTS[value].label);
  }

  function renderReplies(accessUntil?: number) {
    return (
      <>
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
          <ReplyList orgId={orgId} filter={filter} accessUntil={accessUntil} />
        </MoneySurfaceErrorBoundary>
      </>
    );
  }

  return (
    <div className="space-y-4">
      <RatingGuide />
      <MoneySurfaceErrorBoundary key={`${orgId}:${accessAttempt}`} fallback={
        <>
          <ReviewAccessLoadError onRetry={() => setAccessAttempt((previous) => previous + 1)} />
          {renderReplies()}
        </>
      }>
        <ReviewAccessState orgId={orgId}>{renderReplies}</ReviewAccessState>
      </MoneySurfaceErrorBoundary>
    </div>
  );
}
