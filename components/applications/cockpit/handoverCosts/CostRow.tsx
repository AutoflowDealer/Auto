import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Amount, rowButton, rowNote, rowWarning } from "../SectionRows";
import type { HandoverCostLine } from "./types";
import { feeTypeLabelKey } from "./constants";

/** What a cost is called: the kind it is recorded as, and its own description when it has one. */
export function costName(cost: Readonly<{ feeType: string; description?: string }>, t: (key: string) => string): ReactNode {
  const kind = t(feeTypeLabelKey(cost.feeType));
  return cost.description ? (
    <>
      {kind} · <bdi>{cost.description}</bdi>
    </>
  ) : (
    kind
  );
}

/** One cost: what it is and how it stands at the start, what was paid at the end with the expectation under it. */
export function CostRow({ name, detail, expectedLabel, expected, actual, t }: Readonly<{
  name: ReactNode;
  detail?: ReactNode;
  expectedLabel: string;
  /** `null` when there is no expectation to show. */
  expected: ReactNode;
  /** `null` until an amount is recorded. */
  actual: string | null;
  t: (key: string) => string;
}>) {
  return (
    <div className="flex items-baseline justify-between gap-5">
      <div className="min-w-0 break-words">
        <p>{name}</p>
        {detail && <div className={rowNote}>{detail}</div>}
      </div>
      <dl className="max-w-[60%] shrink-0 text-end">
        <div className="font-bold">
          <dt className="sr-only">{t("CostActual")}</dt>
          <dd>
            {actual === null ? t("FactUnavailable") : <Amount>{actual}</Amount>}
          </dd>
        </div>
        <div className={rowNote}>
          <dt className="inline">{expectedLabel} </dt>
          <dd className="inline tabular-nums">{expected ?? t("FactUnavailable")}</dd>
        </div>
      </dl>
    </div>
  );
}

export type CostLineForm = "RECONCILE" | "EDIT" | "REMOVE";

/** What the viewer may do with one recorded cost, or why they may not. */
export function CostLineActions({
  line,
  hasActual,
  inDealCurrency,
  canManage,
  canReconcile,
  mayReconcile,
  reconcileOffered,
  mayUndo,
  busy,
  t,
  onOpen,
}: Readonly<{
  line: Pick<HandoverCostLine, "_id" | "status">;
  hasActual: boolean;
  /** A line in another currency than the deal's can only be removed: its figures are not the deal's. */
  inDealCurrency: boolean;
  canManage: boolean;
  /** The raw right, for the waiting note. */
  canReconcile: boolean;
  /** The right with the closed-deal rule applied. */
  mayReconcile: boolean;
  reconcileOffered: boolean;
  mayUndo: boolean;
  busy: boolean;
  t: (key: string) => string;
  onOpen: (form: CostLineForm) => void;
}>) {
  if (!canManage && !(mayReconcile && inDealCurrency)) return null;
  const reconcilable = inDealCurrency && hasActual && line.status !== "RECONCILED" && reconcileOffered;
  const action = (form: CostLineForm, labelKey: string) => (
    <Button type="button" variant="outline" className={rowButton} disabled={busy} onClick={() => onOpen(form)}>
      {t(labelKey)}
    </Button>
  );
  return (
    <div className="mt-1 flex flex-wrap items-center gap-2 empty:hidden">
      {canManage && !inDealCurrency && (
        <span className={cn("basis-full", rowWarning)} data-testid={`deal-handover-cost-${line._id}-currency`}>
          {t("HandoverCostCurrencyDiffers")}
        </span>
      )}
      {canManage && reconcilable && !canReconcile && (
        <span className={cn("basis-full", rowNote)} data-testid={`deal-handover-reconcile-${line._id}-waiting`}>
          {t("ReconcileNeedsAccountant")}
        </span>
      )}
      {canManage && !mayUndo && (
        <span className={cn("basis-full", rowNote)} data-testid={`deal-handover-cost-${line._id}-reconciled-handoff`}>
          {t("ReconciledNeedsAccountant")}
        </span>
      )}
      {mayReconcile && reconcilable && action("RECONCILE", "ReconcileDealFee")}
      {canManage && inDealCurrency && mayUndo && action("EDIT", "RecordActualCost")}
      {canManage && mayUndo && action("REMOVE", "RemoveHandoverCost")}
    </div>
  );
}
