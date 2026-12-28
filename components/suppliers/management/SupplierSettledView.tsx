import type { FunctionReturnType } from "convex/server";
import type { Wording } from "@/components/dashboard/showroom/wording";
import type { api } from "@/convex/_generated/api";
import { interpolate } from "@/lib/i18n/interpolate";
import { dayInAmman, dueDayText } from "./supplierMoney";
import { incompleteKey, KIND_KEY } from "./SupplierOpenAccounts";
import { SupplierRowDetails } from "./SupplierRowDetails";
import { Money } from "./SupplierStatementMoney";

export type SupplierSettledData = FunctionReturnType<typeof api.supplierStatement.settled>;
type Side = SupplierSettledData["payable"];
type Row = Side["rows"][number];

const quiet = "text-[0.9375rem] text-muted-foreground";
const amber = "font-bold text-(--show-amber-text)";

function SettledAccount({ row, said, today }: Readonly<{ row: Row; said: Wording; today: string }>) {
  const { t, locale } = said;
  // Completion is the server's fact about the obligation. It is not `settledMinor >= dueMinor`: that figure is the cash the
  // supplier moved, which for a margin claim leaves out the customer deposit applied to it.
  const inFull = row.settlement === "COMPLETE";
  const cashBelowClaim = row.settledMinor < row.dueMinor;
  return (
    <li className="grid gap-x-6 gap-y-2 border-b py-4 last:border-b-0 @min-[640px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="min-w-0">
        <p className="font-bold">{t(KIND_KEY[row.kind])}</p>
        <SupplierRowDetails context={row.context} />
      </div>
      <div className="min-w-0 @min-[640px]:text-end">
        <p className="text-lg font-extrabold"><Money minor={row.settledMinor} currency={row.currency} /></p>
        <p className={inFull ? quiet : amber}>
          <span>{t(inFull ? "SuppliersStmtHistorySettled" : "SuppliersStmtHistoryPartly")}</span>
          {!inFull && <> <span>{t("SuppliersStmtHistoryOf")}</span> <Money minor={row.dueMinor} currency={row.currency} /></>}
        </p>
        {inFull && cashBelowClaim && (
          <p className={quiet}>{t("SuppliersStmtHistoryClaimTotal")}: <Money minor={row.dueMinor} currency={row.currency} /></p>
        )}
        <p className={quiet}>{t("SuppliersStmtHistoryLastChange")}: <bdi>{dueDayText(dayInAmman(row.lastChangedAt), today, locale)}</bdi></p>
        {row.basis === "INFERRED_FROM_PAID_STATUS" && <p className={quiet}>{t("SuppliersStmtHistoryInferred")}</p>}
      </div>
    </li>
  );
}

function SettledSide({ id, titleKey, emptyKey, totalKey, scopeKey, side, said, today }: Readonly<{
  id: string;
  titleKey: string;
  emptyKey: string;
  totalKey: string;
  scopeKey?: string;
  side: Side;
  said: Wording;
  today: string;
}>) {
  const { t } = said;
  return (
    <section aria-labelledby={id} className="min-w-0 space-y-2">
      <h3 id={id} className="font-extrabold">{t(titleKey)}</h3>
      {/* An empty list means "none" only when the whole side was read; a cut one says why below. */}
      {side.rows.length === 0 && side.complete && <p className={quiet}>{t(emptyKey)}</p>}
      {side.rows.length > 0 && (
        <ul>{side.rows.map((row) => <SettledAccount key={`${row.kind}:${row.id}`} row={row} said={said} today={today} />)}</ul>
      )}
      {scopeKey && <p className={quiet}>{t(scopeKey)}</p>}
      {side.unverifiedCount > 0 && (
        <p role="note" className={amber}>{interpolate(t("SuppliersStmtHistoryUnverified"), { count: String(side.unverifiedCount) })}</p>
      )}
      {!side.complete && (side.unverifiedCount === 0 || side.incompleteReason === "READ_BUDGET") && (
        <p role="note" className={amber}>{t(incompleteKey(side.incompleteReason))}</p>
      )}
      {!side.complete && <p className="font-bold">{t("SuppliersStmtTotalUnavailable")}</p>}
      {side.complete && side.totals.length > 0 && (
        <dl className="space-y-1">
          {side.totals.map((total) => (
            <div key={total.currency} className="flex flex-wrap justify-between gap-x-4 font-bold">
              <dt>{t(totalKey)}</dt>
              <dd><Money minor={total.settledMinor} currency={total.currency} /></dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

/** Money already paid and received, on two sides that are never put together. */
export function SupplierSettledView({ settled, said, today }: Readonly<{ settled: SupplierSettledData | undefined; said: Wording; today: string }>) {
  const { t } = said;
  if (settled === undefined) return <output className="block text-muted-foreground">{t("SuppliersStmtLoading")}</output>;
  return (
    <div className="space-y-6">
      <SettledSide id="supplier-settled-ap" titleKey="SuppliersStmtHistoryPaidTitle" emptyKey="SuppliersStmtHistoryPaidEmpty"
        totalKey="SuppliersStmtHistoryTotalPaid" side={settled.payable} said={said} today={today} />
      <SettledSide id="supplier-settled-ar" titleKey="SuppliersStmtHistoryReceivedTitle" emptyKey="SuppliersStmtHistoryReceivedEmpty"
        totalKey="SuppliersStmtHistoryTotalReceived" scopeKey="SuppliersStmtHistoryReceivedScope" side={settled.receivable} said={said} today={today} />
    </div>
  );
}
