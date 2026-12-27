import { useCallback, useState } from "react";
import type { Doc } from "@/convex/_generated/dataModel";
import { cashPriceEnabled } from "@/lib/cashPricePolicy";
import type { LiveFacts, SaleState } from "../readiness";
import { DEFAULT_TERM_MONTHS, fromStored, saleDraftReducer, type SaleDraftAction, type SaleDraft } from "../saleDraft";
import type { PaymentType, WizardData, WizardLaunchSeed } from "../types";

export type Seed = Partial<WizardData> & WizardLaunchSeed;

/** A sale that was not saved before: empty, from a link, or from an approved request. */
export function newSale(payment: PaymentType | null, seed: Seed | undefined, customerId: string | undefined): SaleState {
  const draft = fromStored({
    vehicleId: seed?.vehicleId ?? "",
    vehiclePrice: seed?.vehiclePrice ?? 0,
    desiredProfit: seed?.desiredProfit ?? 0,
    downPayment: seed?.downPayment ?? 0,
    termMonths: seed?.termMonths ?? DEFAULT_TERM_MONTHS,
    selectedCompanyId: seed?.selectedCompanyId,
    manualProfitRate: seed?.manualProfitRate,
    manualInsuranceRate: seed?.manualInsuranceRate,
    manualExecutionCommission: seed?.manualExecutionCommission,
    manualExecutionFees: seed?.manualExecutionFees,
    manualIncludesCommissionInDebt: seed?.manualIncludesCommissionInDebt,
    leadId: seed?.leadId,
  });
  return {
    draft: payment === "CASH" ? saleDraftReducer(draft, { type: "clearFinance" }) : draft,
    payment,
    customerId: customerId ?? null,
  };
}

/** The customer is held by id and the record is read. An id that cannot be read selects nobody. */
export function useSaleCustomer(openedWith: string | null) {
  const [customerId, setCustomerId] = useState(openedWith);
  const [record, setRecord] = useState<Doc<"customers"> | null>(null);
  // The id stays on the sale, so the saved draft keeps it: the cause is not known here and may pass.
  const [unreadableId, setUnreadableId] = useState<string | null>(null);
  const unavailable = !!customerId && customerId === unreadableId;
  const customer = !unavailable && record && record._id === customerId ? record : null;
  const markUnreadable = useCallback(() => setUnreadableId(customerId), [customerId]);
  let state: LiveFacts["customer"] = "none";
  if (customer) state = "ready";
  else if (unavailable) state = "unavailable";
  else if (customerId) state = "pending";
  return {
    customerId,
    customer,
    state,
    setRecord,
    select: (chosen: Doc<"customers"> | null) => {
      if ((chosen?._id ?? null) === customerId && !unavailable) return;
      setRecord(null);
      setCustomerId(chosen?._id ?? null);
      setUnreadableId(null);
    },
    markUnreadable,
  };
}

export function useCashLines(opening: SaleState, draft: SaleDraft) {
  // Keys locate requests on resume. Only a server-verified grant authorizes a price.
  const [lines, setLines] = useState(() => cashPriceEnabled() ? opening.draft.lines.map(({ vehicleId }) => ({
    vehicleId, lineKey: opening.draft.cashLines?.find(l => l.vehicleId === vehicleId)?.lineKey ?? crypto.randomUUID(),
  })) : undefined);
  function renewLines() {
    if (lines) setLines(draft.lines.map(({ vehicleId }) => ({ vehicleId, lineKey: crypto.randomUUID() })));
  }
  function updateLines(action: SaleDraftAction) {
    if (lines) {
      const next = saleDraftReducer(draft, action);
      if (next.lines !== draft.lines) {
        setLines(next.lines.map(({ vehicleId, unitPrice }) => {
          const same = draft.lines.some(line => line.vehicleId === vehicleId && line.unitPrice === unitPrice);
          const previous = same && lines.find(line => line.vehicleId === vehicleId);
          return previous || { vehicleId, lineKey: crypto.randomUUID() };
        }));
      }
    }
  }
  return { lines, renewLines, updateLines };
}
