import { useQuery } from "convex/react";
import type { Wording } from "@/components/dashboard/showroom/wording";
import { panel, skeletonBar } from "@/components/page-kit/styles";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import { cn } from "@/lib/utils";
import { payableRows, SupplierFigures, SupplierNeededNow } from "./SupplierNeededNow";
import { SupplierOpenAccounts, type StatementRow } from "./SupplierOpenAccounts";
import { SupplierMoneyRows } from "./SupplierMoneyRows";
import { SupplierStatementPlanGate } from "./shared";

export type AccountScope = Readonly<{
  orgId: Id<"organizations">;
  supplierId: Id<"suppliers">;
  said: Wording;
  /** When the account is read for, and that day in Amman. */
  nowMs: number;
  today: string;
}>;

/** Whether the plan holds supplier accounts: undefined until it has answered. */
function useAccountsInPlan(orgId: Id<"organizations">): boolean | undefined {
  const subscription = useQuery(api.subscriptions.getMySubscription, { orgId });
  return subscription === undefined ? undefined : subscription?.planDetails?.gates?.accounting === true;
}

function Loading({ said: { t } }: Pick<AccountScope, "said">) {
  return (
    <output className={cn(panel, "block space-y-3 p-6")}>
      <span className="text-muted-foreground">{t("SuppliersStmtLoading")}</span>
      <span aria-hidden className={cn(skeletonBar, "block h-7 w-3/4")} />
      <span aria-hidden className={cn(skeletonBar, "block h-4 w-1/2")} />
    </output>
  );
}

/** What is needed now, the two sides in short, and every open amount. Shown only to someone who may see the money. */
export function SupplierAccount({ mayPay, onPay, ...scope }: AccountScope & Readonly<{ mayPay: boolean; onPay: (row: StatementRow) => void }>) {
  const { orgId, supplierId, said, nowMs, today } = scope;
  const inPlan = useAccountsInPlan(orgId);
  const statement = useQuery(api.supplierStatement.outstanding, inPlan ? { orgId, supplierId, nowMs } : "skip");
  if (inPlan === false) return <SupplierStatementPlanGate />;
  if (statement === undefined) return <Loading said={said} />;
  const anything = [statement.payable, statement.receivable].some(({ rows, complete }) => rows.length > 0 || !complete);
  const choice = mayPay && payableRows(statement).length > 1;
  return (
    <div className="space-y-7">
      <SupplierNeededNow statement={statement} said={said} today={today} mayPay={mayPay} onPay={onPay} />
      {anything && <SupplierFigures statement={statement} said={said} />}
      {anything
        ? <SupplierOpenAccounts statement={statement} said={said} today={today} onPay={choice ? onPay : undefined} />
        : <p className="text-muted-foreground">{said.t("SuppliersStmtScopeNote")}</p>}
    </div>
  );
}

/** The closed rows about money. They wait for the plan's answer, and say nothing of their own when it is no. */
export function SupplierAccountRows(scope: AccountScope) {
  return useAccountsInPlan(scope.orgId) ? <SupplierMoneyRows {...scope} /> : null;
}
