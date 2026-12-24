import { useEffect, useMemo, useState } from "react";
import { useMutation, useQueries, type RequestForQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { CommandIdentity } from "@/hooks/useCommandIdentity";
import { toast } from "@/components/ui/sonner";
import { getLocalizedErrorMessage, isConvexError } from "@/lib/errors";
import { banksOf, useSideReadResult } from "./useSideReadResult";
import type { ForwardCorrectionKind } from "../ForwardCorrectionDialog";
import type {
  ForwardConfirmOutcome,
  ForwardPaymentValues,
} from "../RecordForwardToFinanceCompanyDialog";
import type { PreFinalizeForward } from "./usePreFinalizeForward";
import { pendingSetOffOnScreen } from "./forwardSetOffFigures";

export function useDealForwardActions({
  orgId,
  applicationId,
  commandId,
  deal,
  preFinalizeForward,
  preFinalizeForwardSkipped,
  costCurrency,
  economicsCurrencyCode,
  canConfirmFinanceDisbursement,
  canViewFinance,
  unwindBars,
  formatEconomics,
  t,
}: Readonly<{
  orgId: Id<"organizations">;
  applicationId: Id<"financeApplications">;
  commandId: CommandIdentity;
  deal:
    | FunctionReturnType<typeof api.dealWorkspace.financedDealCockpit>
    | undefined;
  preFinalizeForward: PreFinalizeForward | undefined;
  /** The status query is not asked, so `undefined` above is not a load in progress. */
  preFinalizeForwardSkipped: boolean;
  costCurrency?: string;
  economicsCurrencyCode: string;
  canConfirmFinanceDisbursement: boolean;
  canViewFinance: boolean;
  /** `undefined` while the unwind status is being read. */
  unwindBars: boolean | undefined;
  formatEconomics: (minor: number) => string;
  t: (key: string) => string;
}>) {
  const recordFinanceCompanyForward = useMutation(
    api.financeCompanyForward.recordFinanceCompanyForward,
  );
  const reverseFinanceCompanyForward = useMutation(
    api.financeCompanyForward.reverseFinanceCompanyForward,
  );
  const reportFinanceCompanyForwardReturned = useMutation(
    api.financeCompanyForward.reportFinanceCompanyForwardReturned,
  );

  const [recordingForward, setRecordingForward] = useState(false);
  const [forwardSubmitting, setForwardSubmitting] = useState(false);
  // SCRUM-974: the correction acts on the payment captured when the dialog OPENED, never on the one on screen at submit.
  const [correctionTarget, setCorrectionTarget] = useState<{
    applicationId: Id<"financeApplications">;
    kind: ForwardCorrectionKind;
    forwardId: Id<"financeCompanyForwards">;
  } | null>(null);
  // Another deal drops the capture, so coming back never reopens it.
  if (correctionTarget && correctionTarget.applicationId !== applicationId) setCorrectionTarget(null);
  // The capture whose request is in flight. A deal switch drops it, and only its own answer clears it.
  const [correctionInFlight, setCorrectionInFlight] = useState<typeof correctionTarget>(null);
  if (correctionInFlight && correctionInFlight.applicationId !== applicationId) setCorrectionInFlight(null);
  const forwardCorrectionSubmitting = correctionInFlight !== null;

  const forwardBlocksTransfer =
    deal?.forward?.applies === true &&
    deal.forward.state !== "SETTLED" &&
    deal.forward.state !== "NOT_DUE";
  /**
   * The figures the payment dialog pins, and the amount it sends. After the close
   * they are the frozen plan's (`money.forward`); before it, the plan the close
   * WOULD freeze (SCRUM-411 P2-01), offered only while the server says the payment
   * is still to be recorded and this caller may record it. The two never overlap:
   * the cockpit's `forward.applies` is false until a plan is frozen.
   */
  const forwardPayment =
    deal?.forward?.applies === true && deal.money?.forward
      ? deal.money.forward
      : preFinalizeForward?.state === "UNPAID" && preFinalizeForward.mayRecord
        ? preFinalizeForward.money
        : null;
  // SCRUM-54: banks a bank-method forward may name. The query needs the SAME pair of
  // permissions as the payment (a manager can hold both without MANAGE_FINANCE), so
  // it is asked only for a caller who holds both.
  const asksBanks = Boolean(forwardPayment && canConfirmFinanceDisbursement && canViewFinance);
  const bankCurrency = costCurrency ?? economicsCurrencyCode;
  const bankQueries = useMemo((): RequestForQueries => {
    if (!asksBanks) return {};
    return {
      read: { query: api.financeCompanyForward.listForwardBankOptions, args: { orgId, currency: bankCurrency } },
    };
  }, [asksBanks, orgId, bankCurrency]);
  const bankRead: FunctionReturnType<typeof api.financeCompanyForward.listForwardBankOptions> | Error | undefined =
    useQueries(bankQueries).read;
  const forwardBankOptions = banksOf(useSideReadResult(bankRead));
  /**
   * The payment the take-back / report-returned control acts on. A finalized
   * deal's comes from the cockpit; before the close, from the server's status of
   * the payment recorded for the plan the close would freeze, which is also how a
   * STALE payment (recorded against other figures) is taken back and re-recorded.
   */
  const forwardCorrectionTargetId =
    deal?.forward?.onBooksForwardId ??
    preFinalizeForward?.onBooksForwardId ??
    null;
  /** SCRUM-1068 D1: the payment on the books was settled by set-off - void only, never "report returned". */
  const onBooksIsSetOff = deal?.forward?.onBooksMethod === "SET_OFF";
  const mayCorrectForward =
    deal?.forward?.planV2 === true
      ? deal.forward.mayRecord === true
      : preFinalizeForward?.mayRecord === true;

  const correctionAvailable =
    mayCorrectForward &&
    !!forwardCorrectionTargetId &&
    unwindBars === false &&
    // A set-off after the transfer can neither be voided (the receipt is confirmed) nor reported returned.
    !(onBooksIsSetOff && deal?.forward?.transferConfirmed === true);
  // A VOID opened before the transfer was confirmed must not stay after it. A confirmed set-off is not
  // `correctionAvailable`, so it takes the general notice: it is never "reported returned".
  const voidOvertaken = correctionTarget?.kind === "VOID" && deal?.forward?.transferConfirmed === true;
  // A frozen plan answers from the cockpit; before the close the pre-finalize status does. Loading is not a change;
  // a skipped status is read, and says nothing is correctable.
  const preFinalizeRead = preFinalizeForward !== undefined || preFinalizeForwardSkipped;
  const correctionInputsRead = !!deal && unwindBars !== undefined && (deal.forward?.planV2 === true || preFinalizeRead);

  // SCRUM-974: the payment under an open correction dialog moved. Close and say so; the operator reopens and reviews.
  useEffect(() => {
    if (correctionTarget?.applicationId !== applicationId || forwardCorrectionSubmitting) return;
    if (!correctionInputsRead) return;
    const sameTarget = correctionAvailable && forwardCorrectionTargetId === correctionTarget.forwardId;
    if (sameTarget && !voidOvertaken) return;
    setCorrectionTarget(null);
    toast.error(t(sameTarget ? "ForwardVoidAfterTransfer" : "DealDialogTargetChanged"));
  }, [
    applicationId,
    correctionAvailable,
    correctionInputsRead,
    correctionTarget,
    forwardCorrectionSubmitting,
    forwardCorrectionTargetId,
    t,
    voidOvertaken,
  ]);

  async function correctForward(reason: string): Promise<void> {
    if (!correctionTarget) return;
    const { kind, forwardId } = correctionTarget;
    const closeThis = () =>
      setCorrectionTarget((current) => (current === correctionTarget ? null : current));
    setCorrectionInFlight(correctionTarget);
    const intent = `forward-correction:${kind}:${applicationId}:${forwardId}:${reason}`;
    try {
      if (kind === "VOID") {
        await reverseFinanceCompanyForward({
          orgId,
          applicationId,
          forwardId,
          reason,
          idempotencyKey: commandId.for(intent),
        });
      } else {
        await reportFinanceCompanyForwardReturned({
          orgId,
          applicationId,
          forwardId,
          reason,
          idempotencyKey: commandId.for(intent),
        });
      }
      commandId.retire(intent);
      toast.success(t("ForwardCorrectionSuccess"));
      closeThis();
    } catch (error) {
      if (isConvexError(error)) commandId.retire(intent);
      toast.error(getLocalizedErrorMessage(error, t));
    } finally {
      setCorrectionInFlight((current) => (current === correctionTarget ? null : current));
    }
  }

  async function recordForward(
    values: ForwardPaymentValues,
  ): Promise<ForwardConfirmOutcome> {
    // The amount pinned with the first attempt, never the live due: a retry
    // after a lost response must be byte-identical (same key, same args).
    const dueMinor = values.expectedAmountMinor;
    if (!dueMinor) return;
    setForwardSubmitting(true);
    // One key per attempt: a retry after a lost response is the
    // SAME command, and a changed input (the bank included) is a new one.
    const intent = `record-forward:${applicationId}:${dueMinor}:${values.method}:${values.bankAccountId ?? ""}:${values.paidAt}:${values.reference ?? ""}`;
    try {
      await recordFinanceCompanyForward({
        orgId,
        applicationId,
        method: values.method,
        ...(values.bankAccountId
          ? { bankAccountId: values.bankAccountId }
          : {}),
        paidAt: values.paidAt,
        expectedAmountMinor: dueMinor,
        reference: values.reference,
        idempotencyKey: commandId.for(intent),
      });
      commandId.retire(intent);
      toast.success(t("ForwardRecordedSuccess"));
      setRecordingForward(false);
    } catch (error) {
      toast.error(getLocalizedErrorMessage(error, t));
      // The server's own answer committed nothing; anything else may have.
      if (isConvexError(error)) commandId.retire(intent);
      else return "UNKNOWN";
    } finally {
      setForwardSubmitting(false);
    }
  }

  // SCRUM-1122: a set-off request for this payment arrived (and its strip is drawn) while the cash dialog was open.
  // The step no longer offers the cash payment, so the dialog closes too; one already submitting keeps its outcome.
  // Adjusting state while rendering on a changed input: https://react.dev/learn/you-might-not-need-an-effect
  if (recordingForward && !forwardSubmitting && pendingSetOffOnScreen(deal) !== null) {
    setRecordingForward(false);
  }

  return {
    blocksTransfer: forwardBlocksTransfer,
    openRecord: () => setRecordingForward(true),
    record: forwardPayment
      ? {
          confirming: recordingForward,
          submitting: forwardSubmitting,
          onOpenChange: setRecordingForward,
          onConfirm: recordForward,
          dueMinor: forwardPayment.dueMinor,
          totalLabel: formatEconomics(forwardPayment.dueMinor),
          depositLabel: formatEconomics(forwardPayment.depositMinor),
          contributionLabel: formatEconomics(forwardPayment.contributionMinor),
          // E, shown only when above zero. `?? 0`: the frontend can deploy before the backend that adds the field.
          ...((forwardPayment.approvalExcessMinor ?? 0) > 0
            ? { excessLabel: formatEconomics(forwardPayment.approvalExcessMinor) }
            : {}),
          bankOptions: forwardBankOptions,
        }
      : undefined,
    // An open dialog stays mounted while its inputs reload, so the typed reason survives.
    correction: correctionAvailable || correctionTarget?.applicationId === applicationId
      ? {
          canVoid: deal?.forward?.transferConfirmed !== true,
          setOff: onBooksIsSetOff,
          open: correctionTarget?.applicationId === applicationId ? correctionTarget.kind : null,
          submitting: forwardCorrectionSubmitting,
          onOpen: (kind: ForwardCorrectionKind) => {
            if (!forwardCorrectionTargetId) return;
            setCorrectionTarget({ applicationId, kind, forwardId: forwardCorrectionTargetId });
          },
          onClose: () => {
            if (!forwardCorrectionSubmitting) setCorrectionTarget(null);
          },
          onConfirm: correctForward,
        }
      : undefined,
  };
}
