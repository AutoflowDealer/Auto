import { usePaginatedQuery } from "convex/react";
import { api } from "@/convex/_generated/api";
import { ClosedRow, ClosedRows } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { outlineButton, skeletonBar } from "@/components/page-kit/styles";
import { counted } from "@/components/dashboard/showroom/wording";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { leadDate } from "./leadDates";
import { ClosedLeadRow } from "./LeadRow";
import { isolated, isQuiet, leadFromRow, LOST_REASONS, quietDays, surelyNotWaiting } from "./leadView";
import type { LeadQueue } from "./useLeadQueue";
import { dataOf } from "./useLeadReads";

const PAGE_SIZE = 25;
/** Quiet for this long, and the list is offered a tidy-up. */
const TIDY_DAYS = 30;
/** One write is made for each, so they are recorded a page at a time. */
const TIDY_AT_ONCE = 25;

/** Those who bought, or those who did not, newest first. Read only once someone opens the row. */
function Closed({ stage, q }: Readonly<{ stage: "WON" | "LOST"; q: LeadQueue }>) {
  const { orgId, access, said } = q.page;
  const { t, locale } = said;
  const { results, status, loadMore } = usePaginatedQuery(api.leads.list, { orgId, stage }, { initialNumItems: PAGE_SIZE });
  if (status === "LoadingFirstPage")
    return (
      <div role="status">
        <span className="sr-only">{t("ProspectLoading")}</span>
        <div aria-hidden className={cn(skeletonBar, "h-6 w-1/2")} />
      </div>
    );
  const leads = results.map(leadFromRow);
  if (leads.length === 0) return <p>{t(status === "Exhausted" ? `ProspectClosedNone_${stage}` : "WorkFinding")}</p>;
  const reasons = LOST_REASONS.map((reason) => [reason, leads.filter((lead) => lead.lostReason === reason).length] as const).filter(([, n]) => n > 0);
  return (
    <>
      {stage === "LOST" && status === "Exhausted" && reasons.length > 0 && (
        <dl className="flex flex-wrap gap-x-6 gap-y-1">
          {reasons.map(([reason, n]) => (
            <div key={reason} className="flex gap-2">
              <dt>{t(`ProspectLost_${reason}`)}</dt>
              <dd className="font-bold">{n}</dd>
            </div>
          ))}
        </dl>
      )}
      <ul>
        {leads.map((lead) => (
          <ClosedLeadRow
            key={lead.id}
            lead={lead}
            said={said}
            orgId={orgId}
            detail={
              stage === "WON"
                ? interpolate(t("ProspectWorkedOn"), { date: leadDate(lead.workedAt, locale) })
                : [t(lead.lostReason ? `ProspectLost_${lead.lostReason}` : "ProspectNoReason"), lead.lostAt && leadDate(lead.lostAt, locale)].filter(Boolean).join(" · ")
            }
          >
            {stage === "LOST" && access.edit && (
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={`${t("ProspectReopen")}: ${lead.name || t("UnknownCustomer")}`}
                onClick={() => q.setDialog({ kind: "reopen", lead })}
                className={outlineButton}
              >
                {t("ProspectReopen")}
              </button>
            )}
          </ClosedLeadRow>
        ))}
      </ul>
      {status !== "Exhausted" && (
        <button type="button" disabled={status !== "CanLoadMore"} onClick={() => loadMore(PAGE_SIZE)} className={cn(outlineButton, "w-full")}>
          {t("WorkMore")}
        </button>
      )}
    </>
  );
}

/** What is not part of today's work: those who bought, those who did not, and names to clear off the list. */
export function ClosedLeads({ q }: Readonly<{ q: LeadQueue }>) {
  const { access, said } = q.page;
  const { t, now } = said;
  // Someone who waits for us, or may, is never tidied away, however old their record is.
  const surely = surelyNotWaiting(dataOf(q.reads.waiting));
  const old = q.open.filter((lead) => isQuiet(lead, now) && quietDays(lead, now) >= TIDY_DAYS && surely(lead.id)).sort((a, b) => a.workedAt - b.workedAt);
  const some = old.slice(0, TIDY_AT_ONCE);
  const canTidy = access.edit && q.allRead && old.length > 0;
  return (
    <ClosedRows>
      <ClosedRow title={t("ProspectBought")} summary={t("ProspectBoughtNote")} startOpen={q.startWithBought}>
        <LoadBoundary failed={t("ProspectFailed")}>
          <Closed stage="WON" q={q} />
        </LoadBoundary>
      </ClosedRow>
      <ClosedRow title={t("ProspectNotBought")} summary={t("ProspectNotBoughtNote")}>
        <LoadBoundary failed={t("ProspectFailed")}>
          <Closed stage="LOST" q={q} />
        </LoadBoundary>
      </ClosedRow>
      {canTidy && (
        <ClosedRow title={t("ProspectTidy")} summary={counted(said, "ProspectTidyCount", old.length)}>
          <p>{t("ProspectTidyNote")}</p>
          <p className="text-muted-foreground">
            {some.map((lead) => isolated(lead.name || t("UnknownCustomer"))).join(said.locale === "ar" ? "، " : ", ")}
          </p>
          <button type="button" aria-haspopup="dialog" onClick={() => q.setDialog({ kind: "lost", leads: some })} className={outlineButton}>
            {counted(said, "ProspectTidyDo", some.length)}
          </button>
        </ClosedRow>
      )}
    </ClosedRows>
  );
}
