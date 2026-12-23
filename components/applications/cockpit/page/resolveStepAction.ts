import type { WorkflowAction } from "../DealWorkflowAction";
import type { useDealFinanceDecision } from "../useDealFinanceDecision";

/** The step's action with any target the page owns resolved to its own handler (SCRUM-417). */
export function resolveStepAction(action: WorkflowAction, { financeDialogs, openPapers, settleSupplier }: Readonly<{
  financeDialogs: ReturnType<typeof useDealFinanceDecision>["openDialog"];
  /** Absent when the page has no documents to open. */
  openPapers: (() => void) | undefined;
  settleSupplier: (action: WorkflowAction) => WorkflowAction;
}>): WorkflowAction {
  if (action.unavailableReasonKey || !action.opens) return action;
  switch (action.opens) {
    case "RECORD_QUOTATION":
    case "RECORD_APPRAISAL":
    case "RECORD_APPROVAL":
    case "RECORD_MANUAL_LETTER":
      return { ...action, onStart: financeDialogs[action.opens] };
    case "DOCUMENTS":
      return openPapers ? { ...action, onStart: openPapers } : { ...action, unavailableReasonKey: "DocumentsNeedUploader" };
    case "SETTLE_SUPPLIER":
      return settleSupplier(action);
  }
}
