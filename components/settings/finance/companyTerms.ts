import type { Doc, Id } from "@/convex/_generated/dataModel";
import { parseMajorToMinor } from "@/lib/financeFeeTemplateForm";
import { calculateUnifiedMurabaha, isRequestedFinancingTermValid, matchingCustomerEligibilityStatusIds } from "@/lib/financing";
import { PERCENT_DECIMAL_PLACES } from "@/lib/financingEconomics";
import { moneyDisplayScale } from "@/lib/moneyDisplay";

/**
 * A finance company's terms as the owner reads and writes them (SCRUM-1207). A term nobody answered
 * is left out of what is sent: it is never turned into 0, 100 or "no". Pure, without React.
 */
export type Company = Pick<
  Doc<"financeCompanies">,
  | "_id" | "name" | "isActive" | "editRevision" | "acceptedStatuses"
  | "profitRate" | "maxTermMonths" | "gracePeriodMonths" | "insuranceRate" | "adminFees" | "commission"
  | "includesCommissionInDebt" | "maxFinancingLTV" | "defaultLtvPercent" | "customerFirstPaymentOffsetsUnfinancedShare"
>;
export type KindId = Id<"orgCustomerStatuses">;
export type Kind = { id: KindId; name: string };
/** The kinds of work shown now; undefined while they load, null when they could not be loaded. */
export type Kinds = readonly Kind[] | null | undefined;

/** Why the kinds of work are not known. */
export const kindsUnknown = (kinds: null | undefined) => (kinds === null ? "KindFailed" : "FinCoKindsLoading");

const NUMBER_TERMS = [
  "profitRate", "maxTermMonths", "gracePeriodMonths", "adminFees", "defaultLtvPercent", "maxFinancingLTV", "insuranceRate", "commission",
] as const;
export type NumberTerm = (typeof NUMBER_TERMS)[number];
type NumberRule = Readonly<{ kind: "percent" | "share" | "months" | "money"; needed: boolean }>;

/** The terms written as numbers. "share" is a percentage the server keeps above 0 and up to 100. */
const NUMBERS: Readonly<Record<NumberTerm, NumberRule>> = {
  profitRate: { kind: "percent", needed: true },
  maxTermMonths: { kind: "months", needed: true },
  gracePeriodMonths: { kind: "months", needed: true },
  adminFees: { kind: "money", needed: false },
  defaultLtvPercent: { kind: "share", needed: false },
  maxFinancingLTV: { kind: "share", needed: false },
  insuranceRate: { kind: "percent", needed: false },
  commission: { kind: "money", needed: false },
};

/** "" while nobody has answered. */
export type Answer = "" | "yes" | "no";
/** "" while nobody has said who the company accepts. */
export type Who = "" | "everyone" | "some";

export type TermsForm = Readonly<
  Record<NumberTerm, string> & {
    name: string;
    /** Does the customer's first payment count toward the part the company does not pay? */
    offsets: Answer;
    /** Does the company charge its profit on its commission too? */
    profitOnCommission: Answer;
    who: Who;
    kinds: readonly KindId[];
  }
>;
export type TermsField = Exclude<keyof TermsForm, "kinds">;
/** What is wrong with a field, as the key of its sentence. */
export type Problems = Partial<Record<TermsField, string>>;

const answerOf = (stored: boolean | undefined): Answer => (stored === undefined ? "" : stored ? "yes" : "no");
const writtenAs = (stored: number | undefined) => (stored === undefined ? "" : String(stored));

/** An empty list means everyone, but a company the server stopped for having nobody left has one too. */
function whoOf(company: Company): Who {
  if (company.acceptedStatuses?.length) return "some";
  return company.isActive ? "everyone" : "";
}

/** The form as it opens: a new company has nothing written for the owner. */
export function formOf(company?: Company): TermsForm {
  const flat = company?.includesCommissionInDebt;
  return {
    name: company?.name ?? "",
    profitRate: writtenAs(company?.profitRate),
    maxTermMonths: writtenAs(company?.maxTermMonths),
    gracePeriodMonths: writtenAs(company?.gracePeriodMonths),
    adminFees: writtenAs(company?.adminFees),
    defaultLtvPercent: writtenAs(company?.defaultLtvPercent),
    maxFinancingLTV: writtenAs(company?.maxFinancingLTV),
    insuranceRate: writtenAs(company?.insuranceRate),
    commission: writtenAs(company?.commission),
    offsets: answerOf(company?.customerFirstPaymentOffsetsUnfinancedShare),
    profitOnCommission: answerOf(flat === undefined ? undefined : !flat),
    who: company ? whoOf(company) : "",
    kinds: company?.acceptedStatuses ?? [],
  };
}

/**
 * What `updateCompany` asks for on every save, as it is stored. An unset term stays `undefined`, which
 * Convex leaves out of what it sends. Who it accepts is not in it: that is sent only when answered.
 */
export function storedTerms(company: Company): Terms {
  return {
    name: company.name,
    isActive: company.isActive,
    profitRate: company.profitRate,
    maxTermMonths: company.maxTermMonths,
    gracePeriodMonths: company.gracePeriodMonths,
    adminFees: company.adminFees,
    insuranceRate: company.insuranceRate,
    commission: company.commission,
    includesCommissionInDebt: company.includesCommissionInDebt,
    maxFinancingLTV: company.maxFinancingLTV,
    defaultLtvPercent: company.defaultLtvPercent,
    customerFirstPaymentOffsetsUnfinancedShare: company.customerFirstPaymentOffsetsUnfinancedShare,
  };
}
export type Terms = Omit<Company, "_id" | "editRevision">;

const DECIMALS = { percent: PERCENT_DECIMAL_PLACES, share: PERCENT_DECIMAL_PLACES, months: 0 } as const;

/** One number as written. Left as it opened, it is the stored number itself, to the last decimal. */
export function readNumber(term: NumberTerm, written: string, stored: number | undefined, currency: string): { value?: number; problem?: string } {
  const { kind, needed } = NUMBERS[term];
  const text = written.trim();
  if (!text) {
    // An omitted term means "leave it alone" to the server: blanking a stored one would look saved and not be.
    if (stored !== undefined && !needed) return { problem: "FinCoCannotClear" };
    return needed ? { problem: "FinCoNeedNumber" } : {};
  }
  let value = stored;
  if (value === undefined || text !== writtenAs(stored)) {
    const decimals = kind === "money" ? moneyDisplayScale(currency) : DECIMALS[kind];
    const parsed = parseMajorToMinor(text, decimals);
    if (!parsed.ok) return { problem: parsed.problem === "TOO_PRECISE" ? (kind === "months" ? "FinCoWholeMonths" : "FinCoTooPrecise") : "FinCoNotANumber" };
    value = parsed.minor / 10 ** decimals;
  }
  if (kind === "share" && (value <= 0 || value > 100)) return { problem: "FinCoShareRange" };
  if (term === "maxTermMonths" && value < 1) return { problem: "FinCoTermRange" };
  return { value };
}

const sameKinds = (one: readonly KindId[], other: readonly KindId[]) =>
  one.length === other.length && one.every((id) => other.includes(id));

export type WhoAnswer = Pick<TermsForm, "who" | "kinds">;

/** Who a company accepts, as answered. `left` is the choice without the kinds that are no longer shown. */
export function readWho({ who, kinds }: WhoAnswer, shown: Kinds): { accepted: KindId[] } | { problem: string; left?: KindId[] } {
  if (who === "") return { problem: "FinCoNeedWho" };
  if (who === "everyone") return { accepted: [] };
  if (!shown) return { problem: kindsUnknown(shown) };
  // Only the ones that still exist and are shown: the server drops the others, and may stop the company.
  const accepted = kinds.filter((id) => shown.some((kind) => kind.id === id));
  // Never dropped in silence: the owner looks at what is left, and the next press saves it.
  if (accepted.length < kinds.length) return { problem: "FinCoKindGone", left: accepted };
  return accepted.length ? { accepted } : { problem: "FinCoNeedKind" };
}

/** Reads the whole form: what is wrong with it, or the terms to send. */
export function readTerms({ form, company, kinds, currency }: Readonly<{
  form: TermsForm;
  /** As it was when the form opened. Left out for a new company. */
  company?: Company;
  kinds: Kinds;
  currency: string;
}>): { problems: Problems; kindsLeft?: KindId[]; terms?: Terms; changed: boolean } {
  const opened = formOf(company);
  const problems: Problems = {};
  const numbers: Partial<Record<NumberTerm, number>> = {};
  for (const term of NUMBER_TERMS) {
    const { value, problem } = readNumber(term, form[term], company?.[term], currency);
    if (problem) problems[term] = problem;
    if (value !== undefined) numbers[term] = value;
  }
  const { profitRate, maxTermMonths, gracePeriodMonths, ...optional } = numbers;
  if (gracePeriodMonths !== undefined && maxTermMonths !== undefined && gracePeriodMonths >= maxTermMonths)
    problems.gracePeriodMonths ??= "FinCoGraceTooLong";
  // `assertDealerRulesValid` refuses a share above the most the company lends.
  if ((numbers.defaultLtvPercent ?? 0) > (numbers.maxFinancingLTV ?? 100)) problems.defaultLtvPercent ??= "FinCoShareAboveMost";

  const typedName = form.name.trim();
  if (!typedName) problems.name = "SetListNeedName";
  // Left as it was, it is not sent, and so not judged either: the server keeps what it has.
  const isWhoAnswered = !company || form.who !== opened.who || !sameKinds(form.kinds, opened.kinds);
  const who = isWhoAnswered ? readWho(form, kinds) : undefined;
  if (who && "problem" in who) problems.who = who.problem;

  if (Object.keys(problems).length || profitRate === undefined || maxTermMonths === undefined || gracePeriodMonths === undefined)
    return { problems, kindsLeft: who && "left" in who ? who.left : undefined, changed: true };
  const terms: Terms = {
    // The same trimming in the comparison and in what is sent; an untouched name goes back as stored.
    name: company && typedName === company.name.trim() ? company.name : typedName,
    isActive: company?.isActive ?? true,
    profitRate,
    maxTermMonths,
    gracePeriodMonths,
    ...optional,
    ...(form.profitOnCommission ? { includesCommissionInDebt: form.profitOnCommission === "no" } : {}),
    ...(form.offsets ? { customerFirstPaymentOffsetsUnfinancedShare: form.offsets === "yes" } : {}),
    ...(who && "accepted" in who ? { acceptedStatuses: who.accepted } : {}),
  };
  const before: Record<string, unknown> = company ? storedTerms(company) : {};
  const changed = !company || Object.entries(terms).some(([term, value]) => value !== before[term]);
  return { problems, terms, changed };
}

/**
 * Whether this company is set up for a quote. `quotes.saveQuote` refuses one without a fee, and one
 * without a kind of work that is shown now and that the company accepts. "stopsLater" is another gap:
 * the quote is saved, and the deal misses an answer later. The amounts of a quote are not judged here.
 */
export type Readiness = "stopped" | "noFee" | "unknown" | "noKind" | "noMatch" | "stopsLater" | "ready";
export function readinessOf(company: Company, kinds: Kinds): Readiness {
  if (!company.isActive) return "stopped";
  if (company.adminFees === undefined) return "noFee";
  if (!kinds) return "unknown";
  if (!kinds.length) return "noKind";
  if (!matchingCustomerEligibilityStatusIds(kinds.map((kind) => kind.id), company.acceptedStatuses).length) return "noMatch";
  if (company.defaultLtvPercent === undefined || company.customerFirstPaymentOffsetsUnfinancedShare === undefined) return "stopsLater";
  return "ready";
}

/** The car of the worked example, in the dealership's currency. */
export const EXAMPLE = { vehiclePrice: 15000, downPayment: 1500, termMonths: 84 } as const;
export type ExampleRow =
  | { financed: number; instalment: number }
  | { missing: Exclude<Readiness, "stopsLater" | "ready"> | "term" | "grace" | "noFigure" };

/** What this company's quote would say for the example car, worked out as `quotes.saveQuote` does. */
export function exampleFor(company: Company, kinds: Kinds): ExampleRow {
  const readiness = readinessOf(company, kinds);
  if (readiness !== "ready" && readiness !== "stopsLater") return { missing: readiness };
  if (EXAMPLE.termMonths > company.maxTermMonths) return { missing: "term" };
  if (!isRequestedFinancingTermValid({ ...EXAMPLE, gracePeriodMonths: company.gracePeriodMonths, maxTermMonths: company.maxTermMonths }))
    return { missing: "grace" };
  const { financedAmount, totalContractValue, monthlyInstallment } = calculateUnifiedMurabaha({
    ...EXAMPLE,
    commission: company.commission ?? 0,
    // Never the 0: without a fee it returned above.
    processingFees: company.adminFees ?? 0,
    annualProfitRate: company.profitRate,
    annualInsuranceRate: company.insuranceRate ?? 0,
    gracePeriodMonths: company.gracePeriodMonths,
    includesCommissionInDebt: company.includesCommissionInDebt ?? false,
  });
  // The server refuses such a quote too (`assertFinancedMurabahaResultValid`).
  if (![financedAmount, totalContractValue, monthlyInstallment].every(Number.isFinite)) return { missing: "noFigure" };
  return { financed: financedAmount, instalment: monthlyInstallment };
}

/** The companies hiding or deleting this kind of work takes it from, and those left with nobody and so stopped. */
export function companiesLosing(companies: readonly Company[], kind: KindId): { changed: Company[]; stopped: Company[] } {
  const changed = companies.filter((company) => company.acceptedStatuses?.includes(kind));
  return { changed, stopped: changed.filter((company) => company.isActive && company.acceptedStatuses?.every((id) => id === kind)) };
}
