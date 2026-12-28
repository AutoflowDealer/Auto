import Link from "next/link";
import { counted, type Wording } from "@/components/dashboard/showroom/wording";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { cn } from "@/lib/utils";
import { supplierHref, SupplierStatementPlanGate } from "./shared";
import { dueDayText, minorText, mostUrgent } from "./supplierMoney";
import type { Accounts, Balances } from "./useSupplierBalances";

const SENTENCE = "suppliers-now";

function Waiting({ said }: Readonly<{ said: Wording }>) {
  return (
    <div className={cn(panel, "space-y-4 px-[18px] py-[22px] @min-[640px]:p-8")}>
      <output className="sr-only">{said.t("SupChecking")}</output>
      <span aria-hidden className={cn(skeletonBar, "block h-4 w-40")} />
      <span aria-hidden className={cn(skeletonBar, "block h-8 w-4/5")} />
    </div>
  );
}

/** How far the check went, beside every sentence that is about more than one supplier. */
function HowFar({ said, accounts }: Readonly<{ said: Wording; accounts: Accounts }>) {
  const { t } = said;
  const { rows, reachedAll, unread, cutShort, next, before, retry } = accounts;
  return (
    <div className="space-y-3 text-muted-foreground">
      <p>
        {t("SupApart")} {counted(said, reachedAll ? "SupAllChecked" : "SupSomeChecked", rows.length)}
        {unread > 0 && <> {counted(said, "SupUnread", unread)}</>}
        {cutShort && <> {t("SupStoppedReading")}</>}
      </p>
      <p>{t("SupAsOf")} <bdi>{dueDayText(accounts.today, accounts.today, said.locale)}</bdi></p>
      {(next || before || cutShort) && (
        <div className="flex flex-wrap gap-2.5 text-foreground">
          {next && <button type="button" onClick={next} className={outlineButton}>{t("SupNext")}</button>}
          {before && <button type="button" onClick={before} className={outlineButton}>{t("SupBefore")}</button>}
          {cutShort && <button type="button" onClick={retry} className={outlineButton}>{t("WorkRetry")}</button>}
        </div>
      )}
    </div>
  );
}

function WhomWeOwe({ said, orgId, accounts }: Readonly<{ said: Wording; orgId: string; accounts: Accounts }>) {
  const { t, locale } = said;
  const lead = mostUrgent(accounts.rows, accounts.today);
  if (!lead) {
    // No supplier at all: the list below says so.
    if (accounts.reachedAll && accounts.rows.length === 0) return null;
    return (
      <StatusPanel
        id={SENTENCE}
        turn={accounts.everything ? t("SupCalmTurn") : undefined}
        calm
        sentence={t(accounts.everything ? "SupOweNobody" : "SupNoneSoFar")}
      >
        <HowFar said={said} accounts={accounts} />
        <p className="mt-2 text-muted-foreground">{t("SuppliersStmtScopeNote")}</p>
      </StatusPanel>
    );
  }
  const { row, side } = lead;
  const late = side.lateMinor > 0;
  const sentence = late
    ? side.daysLate === null ? t("SupLeadLate") : counted(said, "SupLeadLateDays", side.daysLate, { name: "{name}", amount: "{amount}" })
    : t(side.dueDay ? "SupLeadOweBy" : "SupLeadOwe");
  return (
    <StatusPanel
      id={SENTENCE}
      turn={t(late ? "SupTurn" : "SupTurnNext")}
      sentence={sentence}
      values={{
        name: row.supplier,
        amount: minorText(late ? side.lateMinor : side.oweMinor, side.currency, locale),
        ...(side.dueDay && { date: dueDayText(side.dueDay, accounts.today, locale) }),
      }}
    >
      <Link prefetch={false} href={supplierHref(orgId, row.supplierId)} className={cn(mainButton, "mb-4")}>
        {t("SupOpenThem")}
      </Link>
      <HowFar said={said} accounts={accounts} />
    </StatusPanel>
  );
}

/** Whom the dealership has to pay now, or that there is nobody, or that this could not be checked. */
export function SupplierLead({ said, orgId, balances }: Readonly<{ said: Wording; orgId: string; balances: Balances }>) {
  const { t } = said;
  switch (balances.state) {
    case "withheld":
      return <p role="note" className="text-muted-foreground">{t("SupWithheld")}</p>;
    case "plan":
      return <SupplierStatementPlanGate />;
    case "failed":
      return (
        <div role="alert" className={cn(panel, "px-[18px] py-[22px]")}>
          <p className="font-bold">{t("SupCouldNot")}</p>
          <button type="button" onClick={balances.retry} className={cn(outlineButton, "mt-3")}>{t("WorkRetry")}</button>
        </div>
      );
    case "waiting":
      return <Waiting said={said} />;
    case "open":
      // A later read can still name someone who has waited longer.
      return balances.accounts.checking ? <Waiting said={said} /> : <WhomWeOwe said={said} orgId={orgId} accounts={balances.accounts} />;
  }
}
