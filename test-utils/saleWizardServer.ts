import { getFunctionName } from "convex/server";
import type { Id } from "../convex/_generated/dataModel";
import { PERMISSIONS } from "../convex/utils/permissions";

/**
 * A dealership for the new sale wizard's screen tests: what the server answers,
 * by function name, and what the wizard asked it to do. Invented data only.
 * `vi.mock("convex/react")` returns `convexReact`, so the real steps run on it.
 */
type Args = Record<string, unknown>;
type Answer = (args: Args) => unknown;

const car = (id: string, over: Args = {}) => ({
  _id: id,
  _creationTime: 1,
  orgId: "org_1",
  make: "Changan",
  model: "Eado EV",
  year: 2023,
  color: "White",
  vin: `LS5A3D0000000${id.slice(-1)}001`,
  sellingPrice: 15_000,
  purchasePrice: 12_400,
  status: "AVAILABLE",
  sourceType: "STOCK",
  ...over,
});

export const CARS = [
  car("car_1"),
  car("car_2", { make: "Kia", model: "EV3", color: "Black", sellingPrice: 21_500 }),
  car("car_3", { make: "Honda", model: "e:NS1", color: "Grey", sellingPrice: 17_250, status: "RESERVED" }),
];
export const SOLD_CARS = [
  car("car_9", { make: "Mazda", model: "CX-5", color: "Red", year: 2021, status: "SOLD", fuelType: "Gasoline", transmission: "Automatic" }),
];
export const CUSTOMERS = [
  { _id: "customer_1", _creationTime: 1, orgId: "org_1", firstName: "Nour", lastName: "Saleh", phone: "0790000001", nationalId: "9900000001" },
  { _id: "customer_2", _creationTime: 1, orgId: "org_1", firstName: "Rami", lastName: "Odeh", phone: "0790000002" },
];
const company = (id: string, name: string, over: Args = {}) => ({
  _id: id,
  _creationTime: 1,
  orgId: "org_1",
  name,
  isActive: true,
  profitRate: 5,
  insuranceRate: 0,
  commission: 0,
  adminFees: 100,
  maxFinancingLTV: 100,
  maxTermMonths: 84,
  gracePeriodMonths: 0,
  acceptedStatuses: ["status_1", "status_2"],
  includesCommissionInDebt: true,
  ...over,
});
const COMPANIES = [company("company_1", "Amana Finance"), company("company_2", "Rawabi Finance", { profitRate: 6.5 })];
const VALUATIONS = [
  { _id: "valuation_1", companyId: "company_1", vehicleId: "car_1", valuationAmount: 14_000 },
  { _id: "valuation_2", companyId: "company_2", vehicleId: "car_1", valuationAmount: 9_000 },
];
const STATUSES = [
  { _id: "status_1", label: "Private sector employee" },
  { _id: "status_2", label: "Public sector employee" },
];
const NONE: never[] = [];
const SETTINGS = { _id: "settings_1", currency: "JOD", enabledPaymentTypes: ["CASH", "INSTALLMENT"] };
const MEMBERSHIP = {
  _id: "membership_1",
  roleName: "Owner",
  isSystemOwnerRole: true,
  permissions: [PERMISSIONS.VIEW_EXPENSES, PERMISSIONS.VIEW_COST_PRICE, PERMISSIONS.VIEW_SALES],
};

/** A price verdict as `approvals:profitApprovalStatus` gives it. */
export const verdict = (status: string, margin = 100, minimumProfit = 5_000) => ({ status, margin, minimumProfit });

/** Cars whose id is asked about, all with one availability. */
export const availability = (held: Record<string, string>) => (args: Args) =>
  (args.vehicleIds as string[]).map((vehicleId) => ({ vehicleId, availability: held[vehicleId] ?? "FREE" }));

/** What the wizard holds after step 1, and after step 2 with a finance company. */
export const CAR_CHOICE = { vehicleId: "car_1", vehiclePrice: 15_000 };
export const FINANCE_CHOICE = {
  ...CAR_CHOICE,
  downPayment: 3_000,
  termMonths: 60,
  selectedCompanyId: "company_1",
  customerStatuses: ["status_1"],
};
/** An unfinished sale as the server keeps it. */
export const storedDraft = (wizardData: object, over: object = {}) => ({
  _id: "draft_1" as Id<"wizardDrafts">,
  id: "draft_1" as Id<"wizardDrafts">,
  paymentType: "INSTALLMENT",
  currentStep: 2,
  selectedCustomerId: "customer_1",
  savedAt: 1,
  wizardData: { desiredProfit: 0, downPayment: 0, termMonths: 84, vehiclePrice: 0, vehicleId: "", ...wizardData },
  ...over,
});

function openAnswers(): Record<string, Answer> {
  return {
    "orgSettings:get": () => SETTINGS,
    "memberships:getMyMembership": () => MEMBERSHIP,
    "wizardDrafts:getMyDraft": () => null,
    "vehicles:listAll": ({ status }) => {
      if (status === "AVAILABLE") return CARS;
      return status === "SOURCING" ? NONE : ALL_CARS;
    },
    "vehicleAvailability:pickerAvailability": availability({}),
    "approvals:profitApprovalStatus": () => NO_RULE,
    "expenses:totalByVehicle": () => 0,
    "finance:listCompanies": () => COMPANIES,
    "finance:listValuations": () => VALUATIONS,
    "documents:listRules": () => NONE,
    "orgCustomerStatuses:listForQuotes": () => STATUSES,
    "customers:get": ({ customerId }) => {
      const found = CUSTOMERS.find((customer) => customer._id === customerId);
      if (!found) throw new Error("Customer not found in this organization.");
      return found;
    },
    "customers:search": () => CUSTOMERS,
  };
}
const ALL_CARS = [...CARS, ...SOLD_CARS];
const NO_RULE = { status: "NOT_REQUIRED", margin: 1, minimumProfit: 0 };

export const saleServer = {
  /** What each query answers. `undefined` is still loading; a throw is a failed read. */
  answers: openAnswers(),
  /** What each mutation does; without one it succeeds with null. */
  mutations: {} as Record<string, (args: Args) => Promise<unknown>>,
  /** The mutations that were called, in order. */
  sent: [] as { name: string; args: Args }[],
  reset() {
    this.answers = openAnswers();
    this.mutations = {
      "wizardDrafts:saveDraft": async () => ({ id: "draft_1", savedAt: this.to("wizardDrafts:saveDraft").length + 1 }),
      "wizardDrafts:clearDraft": async () => "cleared",
    };
    this.sent.length = 0;
  },
  /** What was sent to one mutation. */
  to(name: string) {
    return this.sent.filter((call) => call.name === name).map((call) => call.args);
  },
};

function read(reference: never, args: Args): unknown {
  const name = getFunctionName(reference);
  const answer = saleServer.answers[name];
  if (!answer) throw new Error(`saleWizardServer has no answer for ${name}`);
  return answer(args);
}

const senders = new Map<string, (args: Args) => Promise<unknown>>();

export const convexReact = {
  useQuery: (reference: never, args: Args | "skip") => (args === "skip" ? undefined : read(reference, args)),
  // As Convex does: one failed read is an Error value beside the others.
  useQueries: (requests: Record<string, { query: never; args: Args }>) =>
    Object.fromEntries(
      Object.entries(requests).map(([key, { query, args }]) => {
        try {
          return [key, read(query, args)];
        } catch (error) {
          return [key, error];
        }
      })
    ),
  useMutation: (reference: never) => {
    const name = getFunctionName(reference);
    const known = senders.get(name);
    if (known) return known;
    const send = (args: Args) => {
      saleServer.sent.push({ name, args });
      return saleServer.mutations[name]?.(args) ?? Promise.resolve(null);
    };
    senders.set(name, send);
    return send;
  },
};
