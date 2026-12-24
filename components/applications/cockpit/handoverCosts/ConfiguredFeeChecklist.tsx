import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { Amount, groupHeading, rowButton, rowLine, rowList, rowWarning, sectionNote } from "../SectionRows";
import type {
  HandoverCostLine,
  ExpectedHandoverRow,
  HandoverExpectedCosts,
  HandoverCostsDenomination,
} from "./types";
import { STATUS_LABEL } from "./constants";
import { CostLineActions, costName, CostRow } from "./CostRow";
import { TemplateActualForm } from "./TemplateActualForm";
import { ActualForm } from "./ActualForm";
import { VoidForm } from "./VoidForm";
import { FeeFigures, FeeVariance } from "./FeeFigures";
import { ReconcileForm } from "./ReconcileForm";
import type { HandoverCostsPanelProps } from "./panelProps";

export function ConfiguredFeeChecklist({
  checklist,
  lines,
  money,
  t,
  scaleOf,
  denomination,
  canManage,
  canReconcile,
  mayReconcile,
  submittingAny,
  paymentPending,
  editingId,
  voidingId,
  reconcilingId,
  recordingTemplateIndex,
  setEditingId,
  setVoidingId,
  setReconcilingId,
  setRecordingTemplateIndex,
  closeAddForm,
  mayUndo,
  renderPaymentRow,
  onReconcile,
  onRecordActual,
  onVoid,
  onRecordTemplateActual,
  onAbandonTemplateActual,
}: Readonly<{
  checklist: HandoverExpectedCosts;
  lines: ReadonlyArray<HandoverCostLine>;
  scaleOf: (currency: string) => number;
  recordingTemplateIndex: number | null;
  setRecordingTemplateIndex: (index: number | null) => void;
  money: (minor: number, currency: string) => string;
  t: (key: string) => string;
  denomination: HandoverCostsDenomination;
  /** The raw `create:finance_application` right (the waiting notes read it as given). */
  canManage: boolean;
  /** The raw `confirm:finance_disbursement` right, as the panel received it. */
  canReconcile: boolean;
  /** `canReconcile` with the closed-deal rule applied. */
  mayReconcile: boolean;
  submittingAny: boolean;
  paymentPending: boolean;
  editingId: string | null;
  voidingId: string | null;
  reconcilingId: string | null;
  setEditingId: (id: string | null) => void;
  setVoidingId: (id: string | null) => void;
  setReconcilingId: (id: string | null) => void;
  /** Hides the add form; false while an attempt is in flight (the caller must not proceed). */
  closeAddForm: () => boolean;
  mayUndo: (status: string) => boolean;
  renderPaymentRow: (line: HandoverCostLine | undefined) => ReactNode;
  onReconcile: HandoverCostsPanelProps["onReconcile"];
  onRecordActual: HandoverCostsPanelProps["onRecordActual"];
  onVoid: HandoverCostsPanelProps["onVoid"];
  onRecordTemplateActual: HandoverCostsPanelProps["onRecordTemplateActual"];
  onAbandonTemplateActual: HandoverCostsPanelProps["onAbandonTemplateActual"];
}>) {
  /**
   * The served line a configured row's actual points at — EXACT lookup, or
   * nothing. The shared edit/void forms act on a LINE, so a row whose line is
   * not in the served payload (a moment between two query results, a legacy
   * payload) gets no edit/void controls rather than a fabricated target.
   */
  const lineFor = (row: ExpectedHandoverRow): HandoverCostLine | undefined =>
    row.actual === null
      ? undefined
      : lines.find((line) => line._id === row.actual?.feeId);
  /**
   * The recorded actual of a configured row as the variance and figures read it:
   * absent until it has an amount. The currency travels with it, so a gap is
   * drawn only against the expectation's own currency (`FeeVariance`).
   */
  const configuredActual = (row: ExpectedHandoverRow) =>
    row.actual?.actualAmountMinor === undefined
      ? undefined
      : { minor: row.actual.actualAmountMinor, currency: row.actual.currency };
  return (
    <section className="space-y-2" data-testid="deal-handover-expected">
      <h4 className={groupHeading}>{t("HandoverExpectedHeading")}</h4>
      <p className={sectionNote}>{t("HandoverExpectedNote")}</p>
      <ul className={rowList}>
        {checklist.rows.map((row) => (
          <li
            key={row.templateIndex}
            className={rowLine}
            data-testid={`deal-handover-expected-${row.templateIndex}`}
          >
            {recordingTemplateIndex === row.templateIndex &&
            onRecordTemplateActual ? (
              <TemplateActualForm
                row={row}
                scale={scaleOf(checklist.currency)}
                currency={checklist.currency}
                t={t}
                onCancel={(afterUnknown) => {
                  if (afterUnknown) onAbandonTemplateActual?.(row);
                  setRecordingTemplateIndex(null);
                }}
                onSubmit={async (values) => {
                  await onRecordTemplateActual(row, values);
                  setRecordingTemplateIndex(null);
                }}
              />
            ) : (
              <>
                <CostRow
                  name={costName(row, t)}
                  detail={
                    <>
                      {t(
                        (row.actual && STATUS_LABEL[row.actual.status]) ||
                          "CostNotRecorded",
                      )}
                      {row.duplicateIdentity && (
                        <> · {t("TemplateConfiguredTwice")}</>
                      )}
                    </>
                  }
                  expectedLabel={t("CostExpected")}
                  expected={
                    row.expectedAmountMinor === null ? (
                      <span
                        className={rowWarning}
                        data-testid={`deal-handover-expected-${row.templateIndex}-unreadable`}
                      >
                        {t("CostExpectedUnreadable")}
                      </span>
                    ) : (
                      <Amount>{money(row.expectedAmountMinor, checklist.currency)}</Amount>
                    )
                  }
                  actual={
                    row.actual?.actualAmountMinor === undefined
                      ? null
                      : money(row.actual.actualAmountMinor, row.actual.currency)
                  }
                  t={t}
                />
                <FeeVariance
                  expectedMinor={row.expectedAmountMinor}
                  actual={configuredActual(row)}
                  currency={checklist.currency}
                  money={money}
                  t={t}
                  testId={`deal-handover-expected-${row.templateIndex}-variance`}
                />
                {canManage && row.actual === null && onRecordTemplateActual && (
                  <Button
                    type="button"
                    variant="outline"
                    className={cn("mt-1", rowButton)}
                    disabled={submittingAny}
                    onClick={() => {
                      if (!closeAddForm()) return;
                      setEditingId(null);
                      setVoidingId(null);
                      setReconcilingId(null);
                      setRecordingTemplateIndex(row.templateIndex);
                    }}
                  >
                    {t("RecordTemplateActual")}
                  </Button>
                )}
                {row.actual !== null && lineFor(row) && (
                  <CostLineActions
                    line={{ _id: row.actual.feeId, status: row.actual.status }}
                    hasActual
                    inDealCurrency={row.actual.currency === denomination.code}
                    canManage={canManage}
                    canReconcile={canReconcile}
                    mayReconcile={mayReconcile}
                    reconcileOffered={onReconcile !== undefined}
                    mayUndo={mayUndo(row.actual.status)}
                    busy={submittingAny || paymentPending}
                    t={t}
                    onOpen={(form) => {
                      if (!closeAddForm()) return;
                      const feeId = row.actual?.feeId ?? null;
                      setRecordingTemplateIndex(null);
                      setEditingId(form === "EDIT" ? feeId : null);
                      setVoidingId(form === "REMOVE" ? feeId : null);
                      setReconcilingId(form === "RECONCILE" ? feeId : null);
                    }}
                  />
                )}
              </>
            )}
            {row.actual !== null && renderPaymentRow(lineFor(row))}
            {row.actual !== null &&
              editingId === row.actual.feeId &&
              lineFor(row) && (
                <div className="mt-3">
                  <ActualForm
                    line={lineFor(row) as HandoverCostLine}
                    scale={scaleOf(row.actual.currency)}
                    t={t}
                    onCancel={() => setEditingId(null)}
                    onSubmit={async (values) => {
                      await onRecordActual(
                        (lineFor(row) as HandoverCostLine)._id,
                        values,
                      );
                      setEditingId(null);
                    }}
                  />
                </div>
              )}
            {row.actual !== null &&
              voidingId === row.actual.feeId &&
              lineFor(row) && (
                <div className="mt-3">
                  <VoidForm
                    t={t}
                    onCancel={() => setVoidingId(null)}
                    onSubmit={async (reason) => {
                      await onVoid(
                        (lineFor(row) as HandoverCostLine)._id,
                        reason,
                      );
                      setVoidingId(null);
                    }}
                  />
                </div>
              )}
            {row.actual !== null &&
              row.actual.actualAmountMinor !== undefined &&
              reconcilingId === row.actual.feeId &&
              lineFor(row) && (
                <div className="mt-3">
                  <ReconcileForm
                    t={t}
                    testId={`deal-handover-expected-reconcile-${row.templateIndex}-form`}
                    figures={
                      <FeeFigures
                        expectedMinor={row.expectedAmountMinor}
                        actual={configuredActual(row)}
                        currency={checklist.currency}
                        money={money}
                        t={t}
                        varianceTestId={`deal-handover-expected-reconcile-${row.templateIndex}-variance`}
                      />
                    }
                    differs={
                      row.expectedAmountMinor !== null &&
                      row.actual.currency === checklist.currency &&
                      row.expectedAmountMinor !== row.actual.actualAmountMinor
                    }
                    currentActualMinor={row.actual.actualAmountMinor}
                    currentEvidenceRevision={
                      (lineFor(row) as HandoverCostLine)
                        .actualEvidenceRevision ?? 0
                    }
                    formatAmount={(minor) =>
                      money(minor, row.actual?.currency ?? denomination.code)
                    }
                    onCancel={() => setReconcilingId(null)}
                    onSubmit={async (notes, actualMinor, evidenceRevision) => {
                      if (onReconcile) {
                        await onReconcile(
                          (lineFor(row) as HandoverCostLine)._id,
                          notes,
                          actualMinor,
                          evidenceRevision,
                        );
                      }
                      setReconcilingId(null);
                    }}
                  />
                </div>
              )}
          </li>
        ))}
      </ul>
      <h4 className={cn("pt-2", groupHeading)}>{t("AdditionalCostsHeading")}</h4>
    </section>
  );
}
