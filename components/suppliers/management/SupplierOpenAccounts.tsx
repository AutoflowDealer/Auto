import type { FunctionReturnType } from "convex/server";
import { counted, type Wording } from "@/components/dashboard/showroom/wording";
import { outlineButton } from "@/components/page-kit/styles";
import type { api } from "@/convex/_generated/api";
import { interpolate } from "@/lib/i18n/interpolate";
import { cn } from "@/lib/utils";
import { dueDayText } from "./supplierMoney";
import { SupplierRowDetails } from "./SupplierRowDetails";
import { Money } from "./SupplierStatementMoney";

export type SupplierStatementData = FunctionReturnType<typeof api.supplierStatement.outstanding>;
export type StatementSide = SupplierStatementData["payable"];
export type StatementRow = StatementSide["rows"][number];

export const KIND_KEY: Record<StatementRow["kind"], string> = {
  PAYABLE: "SuppliersStmtKindPayable",
  RECEIVABLE: "SuppliersStmtKindReceivable",
  RECOVERY: "SuppliersStmtKindRecovery",
};
export const incompleteKey = (reason: "ROW_LIMIT" | "READ_BUDGET" | undefined) =>
  reason === "READ_BUDGET" ? "SuppliersStmtIncompleteBudget" : "SuppliersStmtIncomplete";
export const isLate = (row: StatementRow) => (row.daysOverdue ?? 0) > 0;

const quiet = "text-[0.9375rem] text-muted-foreground";

function OpenAccount({ row, said, today, onPay }: Readonly<{ row: StatementRow; said: Wording; today: string; onPay?: (row: StatementRow) => void }>) {
  const { t, locale } = said;
  const nameId = `supplier-account-${row.id}`;
  return (
    <li className="grid gap-x-6 gap-y-3 border-b py-4 [overflow-wrap:anywhere] @min-[640px]:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
      <div className="min-w-0">
        <div id={nameId} className="font-bold">{t(KIND_KEY[row.kind])}</div>
        <SupplierRowDetails context={row.context} />
      </div>
      <div className="min-w-0 @min-[640px]:text-end">
        <p className="text-lg font-extrabold"><Money minor={row.outstandingMinor} currency={row.currency} /></p>
        <p className={quiet}>
          {row.dueDate ? interpolate(t("SupDue"), { date: dueDayText(row.dueDate, today, locale) }) : t("SuppliersStmtNoDueDate")}
        </p>
        {isLate(row) && <p className="font-bold text-(--show-accent-text)">{counted(said, "SupLateDays", row.daysOverdue ?? 0)}</p>}
        {row.disputedMinor > 0 && <p className="font-bold text-(--show-amber-text)">{t("SuppliersStmtDisputed")}</p>}
        {onPay && (
          <button type="button" aria-describedby={nameId} onClick={() => onPay(row)} className={cn(outlineButton, "mt-2 inline-flex")}>
            {t("SupOneOfAccount")}
          </button>
        )}
      </div>
    </li>
  );
}

function OpenSide({ id, titleKey, emptyKey, side, said, today, onPay }: Readonly<{
  id: string;
  titleKey: string;
  emptyKey: string;
  side: StatementSide;
  said: Wording;
  today: string;
  onPay?: (row: StatementRow) => void;
}>) {
  const { t } = said;
  return (
    <section aria-labelledby={id} className="min-w-0">
      <h3 id={id} className="text-lg font-extrabold">{t(titleKey)}</h3>
      {/* An empty list means "none" only when the whole side was read. */}
      {side.rows.length === 0 && side.complete && <p className={quiet}>{t(emptyKey)}</p>}
      {side.rows.length > 0 && (
        <ul>
          {side.rows.map((row) => (
            <OpenAccount
              key={`${row.kind}:${row.id}`}
              row={row}
              said={said}
              today={today}
              onPay={onPay && row.kind === "PAYABLE" && row.disputedMinor === 0 ? onPay : undefined}
            />
          ))}
        </ul>
      )}
      {!side.complete && (
        <p role="note" className="mt-2 font-bold text-(--show-amber-text)">{t(incompleteKey(side.incompleteReason))}</p>
      )}
    </section>
  );
}

/** Every amount still open: what the dealership owes, then what it is owed. The two are never put together. */
export function SupplierOpenAccounts({ statement, said, today, onPay }: Readonly<{
  statement: SupplierStatementData;
  said: Wording;
  today: string;
  /** Only for someone who may pay, and only where there is more than one to choose from. */
  onPay?: (row: StatementRow) => void;
}>) {
  const { t } = said;
  return (
    <section aria-labelledby="supplier-statement-title" className="space-y-4">
      <div>
        <h2 id="supplier-statement-title" className="text-xl font-extrabold">{t("SuppliersStmtTitle")}</h2>
        <p className={quiet}>{t("SuppliersStmtNoNetNote")} {t("SuppliersStmtScopeNote")}</p>
      </div>
      <OpenSide id="supplier-statement-ap" titleKey="SuppliersStmtPayableTitle" emptyKey="SuppliersStmtPayableEmpty"
        side={statement.payable} said={said} today={today} onPay={onPay} />
      <OpenSide id="supplier-statement-ar" titleKey="SuppliersStmtReceivableTitle" emptyKey="SuppliersStmtReceivableEmpty"
        side={statement.receivable} said={said} today={today} />
    </section>
  );
}
