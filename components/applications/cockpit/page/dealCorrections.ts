import type { DealCockpitViewProps } from "../DealCockpitViewProps";
import type { DealCockpitData } from "../DealStagePresentation";
import { completedFinanceStageCorrections } from "../financeDecisionActions";
import { manualLetterCorrections } from "../manualFinanceLetterActions";
import { isLiveStageState } from "../DealStagePresentation";
import type { useDealFinanceDecision } from "../useDealFinanceDecision";
import type { Correction } from "./DealOptionsMenu";

type Open = Pick<
  ReturnType<typeof useDealFinanceDecision>,
  "openRecordAppraisal" | "openQuotationCorrection" | "openReopenApproval" | "openDeliveredApprovalCorrection" | "openManualLetter"
>;

/** What can still be corrected on the steps the deal has passed. Each rule decides for itself whether it is offered. */
export function dealCorrections({ deal, financeDecision, stageCorrection, open }: Pick<
  DealCockpitViewProps,
  "financeDecision" | "stageCorrection"
> &
  Readonly<{ deal: DealCockpitData; open: Open }>): Correction[] {
  return deal.stages
    .filter((stage) => !isLiveStageState(stage.state))
    .flatMap((stage): readonly Correction[] => {
      if (stageCorrection?.stageKey === stage.key) return [stageCorrection];
      // SCRUM-1067: the letter before handover, what the dealership sends after it; never the configured reopen.
      if (financeDecision?.manual) {
        return manualLetterCorrections(stage.key, financeDecision.manual, open.openManualLetter);
      }
      return completedFinanceStageCorrections(stage.key, financeDecision, {
        replaceAppraisal: open.openRecordAppraisal,
        correctQuotation: open.openQuotationCorrection,
        reopenApproval: open.openReopenApproval,
        correctDeliveredApproval: open.openDeliveredApprovalCorrection,
      });
    });
}
