import type { ReactNode } from "react";
import { Amount, rowLine, rowList } from "../SectionRows";
import type { HandoverCostLine, HandoverCostsDenomination } from "./types";
import { STATUS_LABEL } from "./constants";
import { CostLineActions, costName, CostRow } from "./CostRow";
import { ActualForm } from "./ActualForm";
import { VoidForm } from "./VoidForm";
import { FeeVariance, LineFigures } from "./FeeFigures";
import { ReconcileForm } from "./ReconcileForm";
import type { HandoverCostsPanelProps } from "./panelProps";

export function HandoverCostLineList({
  live,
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
  setEditingId,
  setVoidingId,
  setReconcilingId,
  closeAddForm,
  mayUndo,
  sectionFeeId,
  renderPaymentRow,
  onReconcile,
  onRecordActual,
  onVoid,
}: Readonly<{
  live: ReadonlyArray<HandoverCostLine>;
  scaleOf: (currency: string) => number;
  /** The execution fee's bound line while its section is drawn: that section acts on it, not this list. */
  sectionFeeId: string | null;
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
}>) {
  return (
    <ul className={rowList}>
      {live.map((line) => (
        <li
          key={line._id}
          className={rowLine}
          data-testid={`deal-handover-cost-${line._id}`}
        >
          {reconcilingId === line._id &&
          line.actualAmountMinor !== undefined ? (
            <ReconcileForm
              t={t}
              testId={`deal-handover-reconcile-${line._id}-form`}
              figures={
                <LineFigures
                  line={line}
                  money={money}
                  t={t}
                  varianceTestId={`deal-handover-reconcile-${line._id}-variance`}
                />
              }
              differs={
                line.estimatedAmountMinor !== undefined &&
                line.estimatedAmountMinor !== line.actualAmountMinor
              }
              currentActualMinor={line.actualAmountMinor}
              currentEvidenceRevision={line.actualEvidenceRevision ?? 0}
              formatAmount={(minor) => money(minor, line.currency)}
              onCancel={() => setReconcilingId(null)}
              onSubmit={async (notes, actualMinor, evidenceRevision) => {
                if (onReconcile) {
                  await onReconcile(
                    line._id,
                    notes,
                    actualMinor,
                    evidenceRevision,
                  );
                }
                setReconcilingId(null);
              }}
            />
          ) : editingId === line._id ? (
            <ActualForm
              line={line}
              scale={scaleOf(line.currency)}
              t={t}
              onCancel={() => setEditingId(null)}
              onSubmit={async (values) => {
                await onRecordActual(line._id, values);
                setEditingId(null);
              }}
            />
          ) : voidingId === line._id ? (
            <VoidForm
              t={t}
              onCancel={() => setVoidingId(null)}
              onSubmit={async (reason) => {
                await onVoid(line._id, reason);
                setVoidingId(null);
              }}
            />
          ) : (
            <>
              <CostRow
                name={costName(line, t)}
                detail={
                  <>
                    {t(STATUS_LABEL[line.status] ?? "CostNotRecorded")}
                    {line.receiptReference && (
                      <>
                        {" · "}
                        {t("ReceiptReferenceLabel")}
                        {": "}
                        <bdi dir="ltr">{line.receiptReference}</bdi>
                      </>
                    )}
                  </>
                }
                expectedLabel={t("CostEstimated")}
                expected={
                  line.estimatedAmountMinor === undefined ? null : (
                    <Amount>{money(line.estimatedAmountMinor, line.currency)}</Amount>
                  )
                }
                actual={
                  line.actualAmountMinor === undefined
                    ? null
                    : money(line.actualAmountMinor, line.currency)
                }
                t={t}
              />
              <FeeVariance
                expectedMinor={line.estimatedAmountMinor ?? null}
                actual={
                  line.actualAmountMinor === undefined
                    ? undefined
                    : {
                        minor: line.actualAmountMinor,
                        currency: line.currency,
                      }
                }
                currency={denomination.code}
                money={money}
                t={t}
                testId={`deal-handover-cost-${line._id}-variance`}
              />
              {line._id !== sectionFeeId && (
                <CostLineActions
                  line={line}
                  hasActual={line.actualAmountMinor !== undefined}
                  inDealCurrency={line.currency === denomination.code}
                  canManage={canManage}
                  canReconcile={canReconcile}
                  mayReconcile={mayReconcile}
                  reconcileOffered={onReconcile !== undefined}
                  mayUndo={mayUndo(line.status)}
                  busy={submittingAny || paymentPending}
                  t={t}
                  onOpen={(form) => {
                    if (!closeAddForm()) return;
                    setEditingId(form === "EDIT" ? line._id : null);
                    setVoidingId(form === "REMOVE" ? line._id : null);
                    setReconcilingId(form === "RECONCILE" ? line._id : null);
                  }}
                />
              )}
            </>
          )}
          {renderPaymentRow(line)}
        </li>
      ))}
    </ul>
  );
}
