import type { VehicleLineItem, WizardData } from "./types";

/**
 * SCRUM-1255: the one sale the wizard edits (docs/adr, "one sale draft").
 * Each car holds its own price and the total is always derived from the cars.
 */
export type SaleDraft = Omit<WizardData, "vehicleId" | "vehiclePrice" | "vehicleItems"> & {
  lines: VehicleLineItem[];
};

type ManualTerms = Partial<
  Pick<
    SaleDraft,
    | "manualProfitRate"
    | "manualInsuranceRate"
    | "manualExecutionCommission"
    | "manualExecutionFees"
    | "manualIncludesCommissionInDebt"
  >
>;

export type SaleDraftAction =
  | { type: "setLines"; lines: VehicleLineItem[] }
  | { type: "setLine"; index: number; line: VehicleLineItem }
  | { type: "setPrice"; vehicleId: string | undefined; price: number }
  | { type: "setDesiredProfit"; desiredProfit: number }
  | { type: "setDownPayment"; downPayment: number }
  | { type: "setTermMonths"; termMonths: number }
  | { type: "toggleStatus"; statusId: string }
  | { type: "selectCompany"; companyId: string }
  | { type: "setManual"; terms: ManualTerms };

export function saleTotal(draft: SaleDraft): number {
  return draft.lines.reduce((sum, line) => sum + (line.unitPrice || 0), 0);
}

/** The draft as the screen holds it: a typed desired profit stays its own figure. */
export function toDraft(data: WizardData): SaleDraft {
  const { vehicleId, vehiclePrice, vehicleItems, ...rest } = data;
  const lines =
    vehicleItems && vehicleItems.length > 1
      ? vehicleItems.map((item) => ({ vehicleId: item.vehicleId, unitPrice: item.unitPrice }))
      : [{ vehicleId, unitPrice: vehiclePrice || 0 }];
  return { ...rest, lines };
}

/**
 * The stored shape (convex/wizardDraftData.ts). The price of each car is final:
 * a single car takes the desired profit into its price, several cars never do.
 * The return type stays inferred: declared as `WizardData`, every optional field
 * becomes "may be missing" and the contract-skew check cannot prove it is sent.
 */
export function toStored(draft: SaleDraft) {
  const isMulti = draft.lines.length > 1;
  return {
    vehicleId: draft.lines[0]?.vehicleId ?? "",
    vehiclePrice: isMulti ? saleTotal(draft) : saleTotal(draft) + (draft.desiredProfit || 0),
    desiredProfit: 0,
    downPayment: draft.downPayment,
    termMonths: draft.termMonths,
    selectedCompanyId: draft.selectedCompanyId,
    manualProfitRate: draft.manualProfitRate,
    manualInsuranceRate: draft.manualInsuranceRate,
    manualExecutionCommission: draft.manualExecutionCommission,
    manualExecutionFees: draft.manualExecutionFees,
    manualIncludesCommissionInDebt: draft.manualIncludesCommissionInDebt,
    recipientName: draft.recipientName,
    customerStatuses: draft.customerStatuses,
    leadId: draft.leadId,
    vehicleItems: isMulti
      ? draft.lines.map((line) => ({ vehicleId: line.vehicleId, unitPrice: line.unitPrice }))
      : undefined,
  } satisfies WizardData;
}

/** Reads a saved draft or an approval snapshot. Reading twice equals reading once. */
export function fromStored(data: WizardData): SaleDraft {
  return toDraft(toStored(toDraft(data)));
}

/** An edit that changes what a finance company would offer clears the chosen one. */
function withoutCompany(draft: SaleDraft): SaleDraft {
  return { ...draft, selectedCompanyId: undefined };
}

/**
 * A car already on the sale keeps its price: the pickers hand over the list
 * price even when the chosen car is picked again.
 */
function heldOr(draft: SaleDraft, line: VehicleLineItem): VehicleLineItem {
  return (
    draft.lines.find((held) => held.vehicleId && held.vehicleId === line.vehicleId && held.unitPrice > 0) ?? line
  );
}

/** Nothing changed, nothing cleared. */
function withLines(draft: SaleDraft, lines: VehicleLineItem[]): SaleDraft {
  const unchanged = lines.length === draft.lines.length && lines.every((line, index) => line === draft.lines[index]);
  return unchanged ? draft : withoutCompany({ ...draft, lines });
}

export function saleDraftReducer(draft: SaleDraft, action: SaleDraftAction): SaleDraft {
  switch (action.type) {
    case "setLines":
      return withLines(draft, action.lines.map((line) => heldOr(draft, line)));
    // One row of the current cars, so two changes waiting for one render both stay.
    // An index that is no longer there changes nothing.
    case "setLine":
      return withLines(
        draft,
        draft.lines.map((line, index) => (index === action.index ? heldOr(draft, action.line) : line))
      );
    // The price belongs to the car it was typed for, not to a car that just replaced it.
    case "setPrice":
      if (draft.lines[0]?.vehicleId !== action.vehicleId) return draft;
      return withoutCompany({
        ...draft,
        lines: draft.lines.map((line, index) => (index === 0 ? { ...line, unitPrice: action.price } : line)),
      });
    case "setDesiredProfit":
      return withoutCompany({ ...draft, desiredProfit: action.desiredProfit });
    case "setDownPayment":
      return withoutCompany({ ...draft, downPayment: action.downPayment });
    case "setTermMonths":
      return withoutCompany({ ...draft, termMonths: action.termMonths });
    case "toggleStatus": {
      const statuses = draft.customerStatuses ?? [];
      const customerStatuses = statuses.includes(action.statusId)
        ? statuses.filter((id) => id !== action.statusId)
        : [...statuses, action.statusId];
      return withoutCompany({ ...draft, customerStatuses });
    }
    case "selectCompany":
      return { ...draft, selectedCompanyId: action.companyId };
    case "setManual":
      return { ...draft, ...action.terms };
  }
}
