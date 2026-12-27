import type { VehicleLineItem, WizardData } from "./types";

/**
 * SCRUM-1255: the one sale the wizard edits (docs/adr, "one sale draft").
 * Each car holds its own price and the total is always derived from the cars.
 */
export type SaleDraft = Omit<WizardData, "vehicleId" | "vehiclePrice" | "vehicleItems"> & {
  lines: VehicleLineItem[];
  /** An edit removed the chosen finance company: the screen says so until one is chosen. */
  companyCleared?: boolean;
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
  /** A car picked or sourced for one row of the sale as it is now. */
  | { type: "setLine"; index: number; line: VehicleLineItem }
  | { type: "addCar"; line: VehicleLineItem }
  | { type: "removeCar"; index: number }
  /** The list price of a car that came without one (a link). A price already there stays. */
  | { type: "setAskingPrice"; vehicleId: string; price: number }
  /** `vehicleId` is the car the price was typed for. */
  | { type: "setPrice"; vehicleId: string; price: number }
  | { type: "setDownPayment"; downPayment: number }
  | { type: "setTermMonths"; termMonths: number }
  | { type: "toggleStatus"; statusId: string }
  | { type: "selectCompany"; companyId: string }
  | { type: "setManual"; terms: ManualTerms }
  | { type: "setRecipient"; recipientName: string }
  | { type: "releaseCustomer" }
  | { type: "clearFinance" }
  | { type: "startFinance" };

export const DEFAULT_TERM_MONTHS = 84;
const NO_CAR: VehicleLineItem = { vehicleId: "", unitPrice: 0 };

export function saleTotal(draft: SaleDraft): number {
  return draft.lines.reduce((sum, line) => sum + (line.unitPrice || 0), 0);
}

/** The stored fields as rows of cars. `fromStored` is how a saved sale is opened. */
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
    cashLines: draft.cashLines?.filter(item => item.vehicleId).map(({ vehicleId, lineKey }) => ({ vehicleId, lineKey })),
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
  return { ...draft, selectedCompanyId: undefined, companyCleared: draft.companyCleared || !!draft.selectedCompanyId };
}

const holds = (draft: SaleDraft, vehicleId: string) => draft.lines.some((line) => line.vehicleId === vehicleId);

/**
 * A car already on the sale keeps its price: the list hands over the list price
 * even when the chosen car is picked again.
 */
function heldOr(draft: SaleDraft, line: VehicleLineItem): VehicleLineItem {
  return (
    draft.lines.find((held) => held.vehicleId && held.vehicleId === line.vehicleId && held.unitPrice > 0) ?? line
  );
}

/** Nothing changed, nothing cleared. */
function withLines(draft: SaleDraft, lines: VehicleLineItem[]): SaleDraft {
  const unchanged =
    lines.length === draft.lines.length &&
    lines.every(
      (line, at) => line.vehicleId === draft.lines[at]?.vehicleId && line.unitPrice === draft.lines[at]?.unitPrice
    );
  return unchanged ? draft : withoutCompany({ ...draft, lines });
}

/**
 * One row of the current cars, so two replies waiting for one render both stay.
 * An index that is no longer there changes nothing; a car is on the sale once.
 */
function withCar(draft: SaleDraft, index: number, line: VehicleLineItem): SaleDraft {
  if (!draft.lines[index]) return draft;
  if (draft.lines.some((row, at) => at !== index && row.vehicleId === line.vehicleId)) return draft;
  return withLines(draft, draft.lines.map((row, at) => (at === index ? heldOr(draft, line) : row)));
}

/** The price belongs to the car it was typed for, not to a car that just replaced it. */
function withPrice(draft: SaleDraft, vehicleId: string, price: number): SaleDraft {
  if (!holds(draft, vehicleId)) return draft;
  return withLines(
    draft,
    draft.lines.map((line) => (line.vehicleId === vehicleId ? { ...line, unitPrice: price } : line))
  );
}

function withStatus(draft: SaleDraft, statusId: string): SaleDraft {
  const statuses = draft.customerStatuses ?? [];
  const customerStatuses = statuses.includes(statusId)
    ? statuses.filter((id) => id !== statusId)
    : [...statuses, statusId];
  return withoutCompany({ ...draft, customerStatuses });
}

/** Cash carries no finance figure at all (D1), so a change of mind starts finance clean. */
function withoutFinance(draft: SaleDraft): SaleDraft {
  const { lines, recipientName, leadId, cashLines } = draft;
  return { lines, recipientName, leadId, ...(cashLines ? { cashLines } : {}), desiredProfit: 0, downPayment: 0, termMonths: 0 };
}

export function saleDraftReducer(draft: SaleDraft, action: SaleDraftAction): SaleDraft {
  switch (action.type) {
    case "setLine":
      return withCar(draft, action.index, action.line);
    case "addCar":
      return holds(draft, action.line.vehicleId)
        ? draft
        : withoutCompany({ ...draft, lines: [...draft.lines, action.line] });
    case "removeCar": {
      if (!draft.lines[action.index]) return draft;
      const lines = draft.lines.filter((_line, index) => index !== action.index);
      return withoutCompany({ ...draft, lines: lines.length > 0 ? lines : [NO_CAR] });
    }
    case "setAskingPrice":
      return draft.lines.some((line) => line.vehicleId === action.vehicleId && !line.unitPrice)
        ? withPrice(draft, action.vehicleId, action.price)
        : draft;
    case "setPrice":
      return withPrice(draft, action.vehicleId, action.price);
    // The same value again is not an edit, so it clears nothing.
    case "setDownPayment":
      return action.downPayment === draft.downPayment
        ? draft
        : withoutCompany({ ...draft, downPayment: action.downPayment });
    case "setTermMonths":
      return action.termMonths === draft.termMonths
        ? draft
        : withoutCompany({ ...draft, termMonths: action.termMonths });
    case "toggleStatus":
      return withStatus(draft, action.statusId);
    case "selectCompany":
      return { ...draft, selectedCompanyId: action.companyId, companyCleared: false };
    case "setManual":
      return { ...draft, ...action.terms };
    case "setRecipient":
      return { ...draft, recipientName: action.recipientName };
    case "releaseCustomer":
      return withoutCompany({ ...draft, customerStatuses: undefined, recipientName: undefined });
    case "clearFinance":
      return withoutFinance(draft);
    case "startFinance":
      return draft.termMonths > 0 ? draft : { ...draft, termMonths: DEFAULT_TERM_MONTHS };
  }
}
