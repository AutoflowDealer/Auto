import type { Id } from "@/convex/_generated/dataModel";
import { isRequestedFinancingTermValid, matchingCustomerEligibilityStatusIds } from "@/lib/financing";
import { financeOffer, type CompanyTerms, type CompanyValuation } from "./financeOffer";
import { fromStored, saleDraftReducer, saleTotal, toStored, type SaleDraft } from "./saleDraft";
import { OTHER_COMPANY_ID, type PaymentType, type WizardData } from "./types";

/** The sale as the wizard holds it. `payment` is null until the person answers the question. */
export interface SaleState {
  draft: SaleDraft;
  payment: PaymentType | null;
  customerId: string | null;
}

/** The server's answer for one car at one price: it carries what it was asked. */
export interface CarVerdict {
  vehicleId: string;
  salePrice: number;
  cashIntent?: { customerId: Id<"customers">; lineKey: string };
  requestId?: Id<"profitApprovalRequests">;
  /** Skip the finance panel for cash. Its decision appears with the identified buyer. */
  livenessOnly: boolean;
  status:
    | "NOT_REQUIRED"
    | "REQUIRED"
    | "PENDING"
    | "APPROVED"
    | "REJECTED"
    | "INVALID"
    | "VEHICLE_DELETED"
    | "NOT_FOUND"
    | "UNREADABLE";
  margin?: number;
  minimumProfit?: number;
}

/** What the server says now. `undefined` (or no verdict for a car) means still loading. */
export interface LiveFacts {
  types: readonly PaymentType[] | undefined;
  verdicts: readonly CarVerdict[];
  companies: readonly CompanyTerms[] | undefined;
  valuations: { vehicleId: string; rows: readonly CompanyValuation[] } | undefined;
  financeFailed?: boolean;
  customer: "none" | "pending" | "unavailable" | "ready";
}

export type Reason =
  | "CAR_MISSING"
  | "PRICE_MISSING"
  | "PRICE_INVALID"
  | "CAR_DELETED"
  | "CHECK_FAILED"
  | "FINANCE_FAILED"
  | "PAYMENT_MISSING"
  | "TYPE_OFF"
  | "SEVERAL_CARS"
  | "DOWN_PAYMENT_TOO_HIGH"
  | "DOWN_PAYMENT_NEGATIVE"
  | "COMPANY_MISSING"
  | "COMPANY_UNAVAILABLE"
  | "STATUS_MISSING"
  | "STATUS_REFUSED"
  | "FEES_MISSING"
  | "MANUAL_FEES_MISSING"
  | "TERM_INVALID"
  | "TERM_TOO_LONG"
  | "LIMIT_EXCEEDED"
  | "APPROVAL_NEEDED"
  | "CUSTOMER_MISSING";

/**
 * Why a step is not finished. `pending`: a fact is loading. `missing`: the
 * person can fill it in on this step. `blocked`: a rule or the server refuses.
 */
export type Blocker =
  | { kind: "pending" }
  | { kind: "missing" | "blocked"; reason: Reason; line?: number; maxTermMonths?: number };

export type WizardStep = 1 | 2 | 3 | 4;

export interface Readiness {
  blockers: Record<1 | 2 | 3, Blocker | null>;
  /** The first step that is not finished; 4 when all are. */
  resumeStep: WizardStep;
  canGenerate: boolean;
  /** False while the first unfinished step still waits for a fact. */
  settled: boolean;
}

const PENDING: Blocker = { kind: "pending" };
const missing = (reason: Reason, line?: number): Blocker =>
  line === undefined ? { kind: "missing", reason } : { kind: "missing", reason, line };

export const isSeveralCars = (draft: SaleDraft) => draft.lines.length > 1;

/** Only one allowed way to pay is not a question. */
export function effectivePayment(
  payment: PaymentType | null,
  types: readonly PaymentType[] | undefined
): PaymentType | null {
  return types?.length === 1 ? (types[0] ?? null) : payment;
}

/** The verdict asked for exactly this car at exactly this price; an older answer does not count. */
export function verdictFor(verdicts: readonly CarVerdict[], line: { vehicleId: string; unitPrice: number }) {
  return verdicts.find((verdict) => verdict.vehicleId === line.vehicleId && verdict.salePrice === line.unitPrice);
}

function carBlocker(draft: SaleDraft, facts: LiveFacts): Blocker | null {
  const rows = draft.lines.map((line, index): Blocker | null => {
    if (!line.vehicleId) return missing("CAR_MISSING", index);
    if (!(line.unitPrice >= 1)) return missing("PRICE_MISSING", index);
    const verdict = verdictFor(facts.verdicts, line);
    if (!verdict) return PENDING;
    if (verdict.status === "VEHICLE_DELETED" || verdict.status === "NOT_FOUND")
      return { kind: "blocked", reason: "CAR_DELETED", line: index };
    if (verdict.status === "INVALID") return { kind: "blocked", reason: "PRICE_INVALID", line: index };
    if (verdict.status === "UNREADABLE") return { kind: "blocked", reason: "CHECK_FAILED", line: index };
    return null;
  });
  if (rows.length === 0) return missing("CAR_MISSING", 0);
  // Something the person can act on now comes before a fact that is still loading.
  return rows.find((row) => row && row.kind !== "pending") ?? rows.find((row) => row !== null) ?? null;
}

function otherTermsBlocker(draft: SaleDraft): Blocker | null {
  if (!isRequestedFinancingTermValid({ termMonths: draft.termMonths, gracePeriodMonths: 0 }))
    return missing("TERM_INVALID");
  return draft.manualExecutionFees === undefined ? missing("MANUAL_FEES_MISSING") : null;
}

function companyBlocker(draft: SaleDraft, facts: LiveFacts): Blocker | null {
  if (!facts.companies) return PENDING;
  const company = facts.companies.find((candidate) => candidate._id === draft.selectedCompanyId);
  if (!company?.isActive) return missing("COMPANY_UNAVAILABLE");
  const statuses = draft.customerStatuses ?? [];
  if (statuses.length === 0) return missing("STATUS_MISSING");
  if (matchingCustomerEligibilityStatusIds(statuses, company.acceptedStatuses?.map((id) => String(id))).length === 0)
    return missing("STATUS_REFUSED");
  if (company.adminFees === undefined) return missing("FEES_MISSING");
  const { termMonths } = draft;
  const { maxTermMonths, gracePeriodMonths } = company;
  if (!isRequestedFinancingTermValid({ termMonths, maxTermMonths, gracePeriodMonths }))
    return { kind: "missing", reason: "TERM_TOO_LONG", maxTermMonths };
  // D8: no limit for this car yet means "checking", not "no limit".
  if (facts.valuations?.vehicleId !== draft.lines[0]?.vehicleId) return PENDING;
  const offer = financeOffer(company, facts.valuations?.rows ?? [], {
    price: saleTotal(draft),
    downPayment: draft.downPayment,
    termMonths,
  });
  return offer.exceedsValuation ? missing("LIMIT_EXCEEDED") : null;
}

function approvalBlocker(draft: SaleDraft, facts: LiveFacts): Blocker | null {
  const line = draft.lines[0];
  const verdict = line ? verdictFor(facts.verdicts, line) : undefined;
  if (!verdict || verdict.livenessOnly) return PENDING;
  if (verdict.status === "NOT_REQUIRED" || verdict.status === "APPROVED") return null;
  return { kind: "blocked", reason: "APPROVAL_NEEDED" };
}

function financeBlocker(draft: SaleDraft, facts: LiveFacts): Blocker | null {
  if (isSeveralCars(draft)) return { kind: "blocked", reason: "SEVERAL_CARS" };
  if (facts.financeFailed) return { kind: "blocked", reason: "FINANCE_FAILED" };
  if (draft.downPayment < 0) return missing("DOWN_PAYMENT_NEGATIVE");
  if (!(draft.downPayment >= 0) || draft.downPayment >= saleTotal(draft)) return missing("DOWN_PAYMENT_TOO_HIGH");
  if (!draft.selectedCompanyId) return missing("COMPANY_MISSING");
  const terms = draft.selectedCompanyId === OTHER_COMPANY_ID ? otherTermsBlocker(draft) : companyBlocker(draft, facts);
  return terms ?? approvalBlocker(draft, facts);
}

function paymentBlocker(sale: SaleState, facts: LiveFacts): Blocker | null {
  if (!facts.types) return PENDING;
  const payment = effectivePayment(sale.payment, facts.types);
  if (!payment) return missing("PAYMENT_MISSING");
  if (!facts.types.includes(payment)) return missing("TYPE_OFF");
  return payment === "INSTALLMENT" ? financeBlocker(sale.draft, facts) : null;
}

function customerBlocker(sale: SaleState, facts: LiveFacts): Blocker | null {
  if (sale.customerId && facts.customer === "pending") return PENDING;
  if (!sale.customerId || facts.customer !== "ready") return missing("CUSTOMER_MISSING");
  if (effectivePayment(sale.payment, facts.types) === "CASH" && sale.draft.cashLines) {
    for (const [index, line] of sale.draft.lines.entries()) {
      const verdict = verdictFor(facts.verdicts, line);
      const key = sale.draft.cashLines.find(item => item.vehicleId === line.vehicleId)?.lineKey;
      if (!verdict || !key || verdict.cashIntent?.customerId !== sale.customerId || verdict.cashIntent.lineKey !== key) return PENDING;
      if (verdict.status === "NOT_REQUIRED" || (verdict.status === "APPROVED" && verdict.requestId)) continue;
      return { kind: "blocked", reason: "APPROVAL_NEEDED", line: index };
    }
  }
  return null;
}

/**
 * SCRUM-1255 (D4): the one rule for the resume step, Next and Generate. Every
 * answer is matched to the current car and price, so a late one never opens a step.
 */
export function readiness(sale: SaleState, facts: LiveFacts): Readiness {
  const blockers = {
    1: carBlocker(sale.draft, facts),
    2: paymentBlocker(sale, facts),
    3: customerBlocker(sale, facts),
  };
  const first = ([1, 2, 3] as const).find((step) => blockers[step] !== null);
  return {
    blockers,
    resumeStep: first ?? 4,
    canGenerate: first === undefined,
    settled: first === undefined || blockers[first]?.kind !== "pending",
  };
}

export interface StoredSale {
  paymentType: string;
  selectedCustomerId: string | null;
  wizardData: WizardData;
}

/**
 * What is saved while the sale is open (D5). Phones read the same row: they
 * order the steps differently and ignore `vehicleItems`, so the stored step is
 * never past 2 and a sale of several cars stays at 1.
 * Keep the serializer's inferred field types for the draft mutation.
 */
export function storedSale(
  sale: SaleState,
  types: readonly PaymentType[] | undefined
) {
  const several = isSeveralCars(sale.draft);
  const chosen = effectivePayment(sale.payment, types);
  const paymentType = several ? "CASH" : (chosen ?? "INSTALLMENT");
  const line = sale.draft.lines[0];
  const draft = paymentType === "CASH" ? saleDraftReducer(sale.draft, { type: "clearFinance" }) : sale.draft;
  return {
    paymentType,
    currentStep: !several && line?.vehicleId && line.unitPrice > 0 ? 2 : 1,
    wizardData: toStored(draft),
  } satisfies { paymentType: PaymentType; currentStep: 1 | 2; wizardData: WizardData };
}

/**
 * Opens a saved sale, ours or a phone's. What is stored before the choice is
 * not a choice: finance without a company, and any sale of several cars.
 */
export function openStored(stored: StoredSale): SaleState {
  const draft = fromStored(stored.wizardData);
  const customerId = stored.selectedCustomerId || null;
  if (stored.paymentType === "CASH")
    return {
      draft: saleDraftReducer(draft, { type: "clearFinance" }),
      payment: isSeveralCars(draft) ? null : "CASH",
      customerId,
    };
  return { draft, payment: draft.selectedCompanyId ? "INSTALLMENT" : null, customerId };
}

/** A saved sale worth asking about: a car, a price, a person or a first payment. */
export function hasContent(stored: StoredSale): boolean {
  const { wizardData: data } = stored;
  return Boolean(
    stored.selectedCustomerId ||
      data.vehicleId ||
      data.vehiclePrice > 0 ||
      data.vehicleItems?.length ||
      data.leadId ||
      data.recipientName?.trim() ||
      data.customerStatuses?.length ||
      data.downPayment > 0
  );
}
