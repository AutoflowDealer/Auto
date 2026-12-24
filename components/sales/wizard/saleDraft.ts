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
  /** `from` is the car being replaced ("" for the empty first row): gone means the answer came too late. */
  | { type: "replaceCar"; from: string; line: VehicleLineItem }
  | { type: "addCar"; line: VehicleLineItem }
  | { type: "removeCar"; index: number }
  | { type: "setPrice"; index: number; price: number }
  | { type: "setDownPayment"; downPayment: number }
  | { type: "setTermMonths"; termMonths: number }
  | { type: "toggleStatus"; statusId: string }
  | { type: "selectCompany"; companyId: string }
  | { type: "setManual"; terms: ManualTerms }
  | { type: "setRecipient"; recipientName: string }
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
 */
export function toStored(draft: SaleDraft): WizardData {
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
  };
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

/** A car is on the sale once, and one already on it keeps the price it has. */
function withCar(draft: SaleDraft, from: string, line: VehicleLineItem): SaleDraft {
  const index = draft.lines.findIndex((held) => held.vehicleId === from);
  const held = draft.lines[index];
  if (!held) return draft;
  if (from === line.vehicleId && !held.unitPrice) return withPrice(draft, index, line.unitPrice);
  if (holds(draft, line.vehicleId)) return draft;
  return withoutCompany({ ...draft, lines: draft.lines.map((row, at) => (at === index ? line : row)) });
}

function withPrice(draft: SaleDraft, index: number, price: number): SaleDraft {
  if (draft.lines[index]?.unitPrice === price) return draft;
  return withoutCompany({
    ...draft,
    lines: draft.lines.map((line, at) => (at === index ? { ...line, unitPrice: price } : line)),
  });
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
  const { lines, recipientName, leadId } = draft;
  return { lines, recipientName, leadId, desiredProfit: 0, downPayment: 0, termMonths: 0 };
}

export function saleDraftReducer(draft: SaleDraft, action: SaleDraftAction): SaleDraft {
  switch (action.type) {
    case "replaceCar":
      return withCar(draft, action.from, action.line);
    case "addCar":
      return holds(draft, action.line.vehicleId)
        ? draft
        : withoutCompany({ ...draft, lines: [...draft.lines, action.line] });
    case "removeCar": {
      const lines = draft.lines.filter((_line, index) => index !== action.index);
      return withoutCompany({ ...draft, lines: lines.length > 0 ? lines : [NO_CAR] });
    }
    case "setPrice":
      return withPrice(draft, action.index, action.price);
    case "setDownPayment":
      return withoutCompany({ ...draft, downPayment: action.downPayment });
    case "setTermMonths":
      return withoutCompany({ ...draft, termMonths: action.termMonths });
    case "toggleStatus":
      return withStatus(draft, action.statusId);
    case "selectCompany":
      return { ...draft, selectedCompanyId: action.companyId, companyCleared: false };
    case "setManual":
      return { ...draft, ...action.terms };
    case "setRecipient":
      return { ...draft, recipientName: action.recipientName };
    case "clearFinance":
      return withoutFinance(draft);
    case "startFinance":
      return draft.termMonths > 0 ? draft : { ...draft, termMonths: DEFAULT_TERM_MONTHS };
  }
}
