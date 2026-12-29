/** An old settlement: the one that waits for a decision, and what an approved one leaves of the profit. */
import { useState } from "react";
import { useQuery } from "convex/react";
import { ClosedRow } from "@/components/page-kit/ClosedRow";
import { LoadBoundary } from "@/components/page-kit/LoadBoundary";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, skeletonBar } from "@/components/page-kit/styles";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { CostAccessNote } from "../CostAccessNote";
import { MinorAmount } from "../page/MoneyLine";
import { minorMoney } from "../page/minorMoney";
import { dayText, todayKey, type Said } from "../page/said";
import { activePlan, type Opening, type Plan, type SettlementReads } from "./useSettlementReads";

/** A month of the server's schedule, kept as its first day at midnight UTC. */
export const monthText = ({ locale }: Pick<Wording, "locale">, month: number) =>
  new Intl.DateTimeFormat(locale === "ar" ? "ar-u-nu-latn" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(month);

type Decide = (plan: Plan, kind: "approve" | "refuse") => void;

/** The parts as the server divided them, and when each one counts. */
export function SevenParts({ plan: { installments, currency }, said }: Readonly<{ plan: Plan; said: Said }>) {
  const { t } = said;
  return (
    <div className="max-w-3xl space-y-3">
      <ul>
        {installments.map(({ sequence, effectiveMonth, amountMinor }) => (
          <li key={sequence} className="flex flex-wrap items-baseline justify-between gap-x-4 border-t py-1.5 first:border-t-0">
            <span>{interpolate(t("PartnersOldPart"), { number: sequence, month: monthText(said, effectiveMonth) })}</span>{" "}
            <span className="ms-auto text-end font-bold"><MinorAmount amount={{ minor: amountMinor, currency }} said={said} /></span>
          </li>
        ))}
      </ul>
      <p>{t("PartnersOldWhen")}</p>
    </div>
  );
}

/** Above the page's own sentence, because it waits for a person. */
export function SettlementWaiting({ reads: { context, plans }, said, onRetry, onDecide }: Readonly<{
  reads: SettlementReads;
  said: Said;
  onRetry: () => void;
  /** Missing for someone who may not decide. */
  onDecide?: Decide;
}>) {
  const { t } = said;
  const plan = plans.state === "ready" ? activePlan(plans.data) : null;
  if (plan?.status !== "PENDING_APPROVAL") return null;
  // The server refuses the approval of whoever recorded it, so it is offered once we know that this is somebody else.
  const own = context.state === "ready" ? context.data.actorId === plan.createdBy : null;
  const approves = onDecide && own === false;
  // Whose turn it is depends on who is looking, so until that is known nobody is named.
  const unknown = onDecide && own === null;
  const turn = approves ? "PartnersOldYourTurn" : "PartnersOldTheirTurn";
  return (
    <StatusPanel
      id="settlement-status"
      turn={t(unknown ? "PartnersOldAnyTurn" : turn)}
      sentence={t("PartnersOldDecide")}
      values={{ amount: minorMoney(said, { minor: plan.totalMinor, currency: plan.currency }) }}
    >
      <p>{interpolate(t("PartnersOldProof"), { reference: `\u2068${plan.supportingReference}\u2069` })}</p>
      <p className="text-muted-foreground">{t("PartnersOldNote")}</p>
      {onDecide && own && <p className="mt-2 font-bold">{t("PartnersOldOwn")}</p>}
      {unknown && <p role="status" className="mt-2 font-bold">{t(context.state === "loading" ? "PartnersOldWhoReading" : "PartnersOldWhoUnread")}</p>}
      {onDecide && (
        <div className="mt-5 flex flex-wrap gap-2.5">
          {approves && (
            <button type="button" aria-haspopup="dialog" onClick={() => onDecide(plan, "approve")} className={mainButton}>{t("PartnersOldYes")}</button>
          )}
          <button type="button" aria-haspopup="dialog" onClick={() => onDecide(plan, "refuse")} className={outlineButton}>{t("PartnersOldNo")}</button>
          {context.state === "failed" && <button type="button" onClick={onRetry} className={outlineButton}>{t("WorkRetry")}</button>}
        </div>
      )}
    </StatusPanel>
  );
}

const Waiting = ({ words }: Readonly<{ words: string }>) => (
  <div role="status">
    <p className="mb-2 text-muted-foreground">{words}</p>
    <div aria-hidden className={cn(skeletonBar, "h-4 w-3/5")} />
  </div>
);

/** Mounted only for someone who may see costs, while the row is open. */
function Report({ orgId, plan, said }: Readonly<{ orgId: Id<"organizations">; plan: Plan; said: Said }>) {
  const { t } = said;
  // The time this report was first shown, kept while it is shown. The time the page asks about can be from before the
  // approval, and so can a clock that is behind the server's.
  const [throughDate] = useState(() => Math.max(Date.now(), plan.approvedAt ?? 0));
  const report = useQuery(api.openingManagementSettlement.report, { orgId, planId: plan._id, throughDate });
  if (report === undefined) return <Waiting words={t("PartnersOldReading")} />;
  const { currency } = report;
  const line = (name: string, minor: number, strong = false) => (
    <div className={cn("flex flex-wrap items-baseline justify-between gap-x-4 border-t py-2.5 first:border-t-0", strong && "text-[1.0625rem] font-extrabold")}>
      <dt>{name}</dt>
      <dd className="ms-auto text-end font-bold"><MinorAmount amount={{ minor, currency }} said={said} /></dd>
    </div>
  );
  return (
    <div className="max-w-3xl space-y-5">
      <div>
        <p className="mb-1 text-muted-foreground">
          {interpolate(t("PartnersOldThrough"), {
            start: dayText(said, report.openingDate),
            end: dayText(said, todayKey({ asOf: report.throughDate, timeZone: said.today.timeZone })),
          })}
        </p>
        <dl>
          {line(t("PartnersOldNet"), report.officialNetIncomeMinor)}
          {line(t("PartnersOldOff"), report.recognisedMinor)}
          {line(t("PartnersOldLeft"), report.managementProfitMinor, true)}
        </dl>
      </div>
      <ul>
        {report.installments.map((part) => (
          <li key={part.sequence} className="flex flex-wrap items-baseline justify-between gap-x-4 border-t py-2.5">
            <span className="min-w-0">
              {interpolate(t("PartnersOldPart"), { number: part.sequence, month: monthText(said, part.effectiveMonth) })}
              <span className="block text-[0.9375rem] text-muted-foreground">
                {interpolate(t(part.recognition === "RECOGNISED" ? "PartnersOldTaken" : "PartnersOldLater"), { month: monthText(said, part.recognitionMonth) })}
              </span>
            </span>
            <span className="ms-auto text-end font-bold"><MinorAmount amount={{ minor: part.amountMinor, currency }} said={said} /></span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What could be shared, for information: it opens no way to share profit out. */
export function ShareableProfit({ orgId, reads: { context, plans }, said, seesCosts, onRetry, onRecord }: Readonly<{
  orgId: Id<"organizations">;
  reads: SettlementReads;
  said: Said;
  seesCosts: boolean;
  onRetry: () => void;
  /** Missing for someone who may not record. */
  onRecord?: (opening: Opening) => void;
}>) {
  const { t } = said;
  function inside() {
    const plan = plans.state === "ready" ? activePlan(plans.data) : null;
    if (plan?.status === "PENDING_APPROVAL") {
      return (
        <>
          <p>{t("PartnersOldWaits")}</p>
          <SevenParts plan={plan} said={said} />
        </>
      );
    }
    if (plan) {
      if (!seesCosts) return <CostAccessNote className="max-w-3xl text-muted-foreground">{t("FinancialStatementCostAccessRequired")}</CostAccessNote>;
      return (
        <LoadBoundary key={plan._id} failed={t("PartnersOldUnread")}>
          <Report orgId={orgId} plan={plan} said={said} />
        </LoadBoundary>
      );
    }
    if (context.state === "failed" || plans.state === "failed") {
      return (
        <div role="alert">
          <p className="font-bold">{t("PartnersOldUnread")}</p>
          <button type="button" onClick={onRetry} className={cn(outlineButton, "mt-3")}>{t("WorkRetry")}</button>
        </div>
      );
    }
    if (context.state !== "ready" || plans.state !== "ready") return <Waiting words={t("PartnersOldReading")} />;
    const opening = context.data.postedOpening;
    // An unknown currency has no known decimals, so no amount in it can be recorded.
    const known = opening !== null && minorMoney(said, { minor: 0, currency: opening.currency }) !== "—";
    return (
      <>
        {/* None is in force here, so any that the server sent was refused. */}
        <p>{t(plans.data.length > 0 ? "PartnersOldRefused" : "PartnersOldNone")}</p>
        {onRecord && !known && <p className="text-muted-foreground">{t("PartnersOldNoStart")}</p>}
        {onRecord && known && (
          <button type="button" aria-haspopup="dialog" onClick={() => onRecord(opening)} className={cn(outlineButton, "px-4")}>
            {t("PartnersOldAdd")}
          </button>
        )}
      </>
    );
  }
  return (
    <ClosedRow title={t("PartnersOldTitle")} summary={t("PartnersOldInfo")}>
      <p className="max-w-3xl text-muted-foreground">{t("PartnersOldNote")}</p>
      {inside()}
    </ClosedRow>
  );
}
