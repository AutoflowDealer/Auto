import Link from "next/link";
import { counted, type Wording } from "@/components/dashboard/showroom/wording";
import { StatusPanel } from "@/components/page-kit/StatusPanel";
import { mainButton, outlineButton, panel, skeletonBar } from "@/components/page-kit/styles";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { supplierHref, SupplierStatementPlanGate } from "./shared";
import { dueDayText, minorText, mostUrgent } from "./supplierMoney";
import type { Accounts, Balances } from "./useSupplierBalances";

const SENTENCE = "suppliers-now";

const dayOf = (said: Wording, accounts: Accounts) => dueDayText(accounts.today, accounts.today, said.locale);
/** Beside amounts that are being checked again: whose day they are from. */
const again = (said: Wording, accounts: Accounts) => interpolate(said.t("SupAgain"), { date: dayOf(said, accounts) });

function Waiting({ said, accounts }: Readonly<{ said: Wording; accounts?: Accounts }>) {
  return (
    <div className={cn(panel, "space-y-4 px-[18px] py-[22px] @min-[640px]:p-8")}>
      <output className="sr-only">{said.t("SupChecking")}</output>
      <span aria-hidden className={cn(skeletonBar, "block h-4 w-40")} />
      <span aria-hidden className={cn(skeletonBar, "block h-8 w-4/5")} />
      {accounts?.older && <p className="text-muted-foreground">{again(said, accounts)}</p>}
    </div>
  );
}

/** How far the check went, beside every sentence that is about more than one supplier. */
function HowFar({ said, accounts }: Readonly<{ said: Wording; accounts: Accounts }>) {
  const { t } = said;
  const { rows, reachedAll, unread, cutShort, next, before, retry } = accounts;
  if (accounts.older) return <p className="text-muted-foreground">{t("SupApart")} {again(said, accounts)}</p>;
  return (
    <div className="space-y-3 text-muted-foreground">
      <p>
        {t("SupApart")} {counted(said, reachedAll ? "SupAllChecked" : "SupSomeChecked", rows.length)}
        {unread > 0 && <> {counted(said, "SupUnread", unread)}</>}
        {cutShort && <> {t("SupStoppedReading")}</>}
      </p>
      <p>{t("SupAsOf")} <bdi>{dayOf(said, accounts)}</bdi></p>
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
  // A read that has not answered can still name someone who has waited longer. Amounts from before it stay, with their date.
  if (accounts.checking && !(accounts.older && lead)) return <Waiting said={said} accounts={accounts} />;
  if (!lead) {
    // No supplier at all: the list below says so.
    if (accounts.reachedAll && accounts.rows.length === 0) return null;
    return (
      <StatusPanel id={SENTENCE} calm sentence={t(accounts.everything ? "SupOweNobody" : "SupNoneSoFar")}>
        <HowFar said={said} accounts={accounts} />
        <p className="mt-2 text-muted-foreground">{t("SuppliersStmtScopeNote")}</p>
      </StatusPanel>
    );
  }
  const { row, side, inOrder, suppliers } = lead;
  const late = side.lateMinor > 0;
  // Nobody is late for certain, and a due day is missing: naming one supplier would say that they come first.
  if (!late && !inOrder && suppliers > 1) {
    return (
      <StatusPanel id={SENTENCE} sentence={counted(said, "SupLeadMany", suppliers)}>
        <p className="mb-4 text-muted-foreground">{t("SupNoOrder")}</p>
        <HowFar said={said} accounts={accounts} />
      </StatusPanel>
    );
  }
  const lateSentence = side.daysLate === null
    ? t(side.disputedMinor > 0 ? "SupLeadLateAtLeast" : "SupLeadLate")
    : counted(said, "SupLeadLateDays", side.daysLate, { name: "{name}", amount: "{amount}" });
  return (
    <StatusPanel
      id={SENTENCE}
      turn={late && t("SupTurn")}
      sentence={late ? lateSentence : t(side.dueDay ? "SupLeadOweBy" : "SupLeadOwe")}
      values={{
        name: row.supplier,
        amount: minorText(late ? side.lateMinor : side.oweMinor, side.currency, locale),
        ...(side.dueDay && { date: dueDayText(side.dueDay, accounts.today, locale) }),
      }}
    >
      {/* A recorded day can stand beside amounts without one, and other suppliers may not be read: it is the earliest of these. */}
      {!late && inOrder && <p className="mb-4 text-muted-foreground">{t("SupEarliestHere")}</p>}
      {side.disputedMinor > 0 && (
        <p className="mb-4 font-bold">{interpolate(t("SupLeadDispute"), { amount: minorText(side.disputedMinor, side.currency, locale) })}</p>
      )}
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
      return <WhomWeOwe said={said} orgId={orgId} accounts={balances.accounts} />;
  }
}
