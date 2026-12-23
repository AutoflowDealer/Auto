import type { ComponentProps } from "react";
import { CancelApplicationDialog } from "../CancelApplicationDialog";
import { CancelCashDealDialog } from "../CancelCashDealDialog";
import { DealClosingDialogs } from "../DealClosingDialogs";
import type { DealCockpitViewProps } from "../DealCockpitViewProps";
import type { FinancialSummaryData } from "../DealFinancialOverview";
import { DealTransferConfirmations, DealTransferCorrections } from "../DealTransferDialogs";
import { UnwindDealDialog } from "../UnwindDealDialog";
import type { T } from "./dealPageText";

/** The confirmations the containers own: this only mounts each one its deal can reach. */
export function DealPageDialogs({
  orgId,
  forwardCorrection,
  chequeReturn,
  unwind,
  cancel,
  cashCancel,
  disbursement,
  profit,
  t,
  ...closing
}: Pick<
  DealCockpitViewProps,
  "orgId" | "forwardCorrection" | "chequeReturn" | "unwind" | "cancel" | "cashCancel" | "disbursement"
> &
  Omit<ComponentProps<typeof DealClosingDialogs>, "handoverManagementProfit"> &
  Readonly<{ profit: FinancialSummaryData["profit"] | undefined; t: T }>) {
  return (
    <>
      <DealClosingDialogs
        {...closing}
        handoverManagementProfit={{
          managementProfitMinor: profit?.available ? profit.amountMinor : null,
          managementProfitClassification:
            profit?.available && profit.basis === "MANAGEMENT_ESTIMATE" ? profit.classification : null,
        }}
        t={t}
      />
      <DealTransferCorrections forwardCorrection={forwardCorrection} chequeReturn={chequeReturn} t={t} />
      {unwind?.offered && orgId && (
        <UnwindDealDialog
          orgId={orgId}
          open={unwind.open}
          status={unwind.status}
          submitting={unwind.submitting}
          error={unwind.error}
          formatMinor={unwind.formatMinor}
          notBefore={unwind.notBefore}
          t={t}
          onOpenChange={unwind.onOpenChange}
          onStart={unwind.onStart}
          onForwardReturn={unwind.onForwardReturn}
          onFinish={unwind.onFinish}
          onAbandon={unwind.onAbandon}
        />
      )}
      {cancel && (
        <CancelApplicationDialog
          open={cancel.confirming}
          submitting={cancel.submitting}
          error={cancel.error}
          isClosed={cancel.isClosed}
          t={t}
          onOpenChange={cancel.onOpenChange}
          onSubmit={cancel.onSubmit}
        />
      )}
      {!cancel && cashCancel && (
        <CancelCashDealDialog
          open={cashCancel.confirming}
          submitting={cashCancel.submitting}
          error={cashCancel.error}
          isCompleted={cashCancel.isCompleted}
          t={t}
          onOpenChange={cashCancel.onOpenChange}
          onSubmit={cashCancel.onSubmit}
        />
      )}
      <DealTransferConfirmations disbursement={disbursement} t={t} />
    </>
  );
}
