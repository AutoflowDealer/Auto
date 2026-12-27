/**
 * What the tests of the approvals page share: the server's answers, invented, and the requests they hold.
 * It imports nothing that a test replaces, so a `vi.mock` factory can load it.
 */
import { act, fireEvent, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import { dictionaries } from "@/lib/i18n/dictionaries";
import type { Decided, DecidedPage, OrgId, Request } from "@/components/approvals/approvalItems";

export const mock = {
  mutate: vi.fn(),
  /** By function name: the answer, or what gives it for the arguments (the same object for the same ones). */
  answers: new Map<string, unknown>(),
  listeners: new Set<() => void>(),
  /** The language of the page, for a test that replaces the provider by `useWords`. */
  locale: "en" as "ar" | "en",
};

/** `usePaginatedQuery` finds its answer under this name, and `useQueries` under the function's own. */
export const listOf = (name: string) => `list of ${name}`;

export async function convexReact() {
  const { getFunctionName } = await import("convex/server");
  const { useReducer, useEffect } = await import("react");
  const answerTo = (ref: never, args: unknown): unknown => {
    const answer = mock.answers.get(getFunctionName(ref));
    return typeof answer === "function" ? answer(args) : answer;
  };
  const useAnswers = () => {
    const [, again] = useReducer((n: number) => n + 1, 0);
    useEffect(() => {
      mock.listeners.add(again);
      return () => void mock.listeners.delete(again);
    }, []);
  };
  return {
    useQuery: (ref: never, args: unknown) => {
      useAnswers();
      return args === "skip" ? undefined : answerTo(ref, args);
    },
    useQueries: (asked: Record<string, { query: never; args: unknown }>) => {
      useAnswers();
      return Object.fromEntries(Object.entries(asked).map(([key, { query, args }]) => [key, answerTo(query, args)]));
    },
    usePaginatedQuery: (ref: never) => {
      useAnswers();
      const answer = mock.answers.get(listOf(getFunctionName(ref)));
      if (answer instanceof Error) throw answer;
      return answer;
    },
    useMutation: (ref: never) => (args: unknown) => mock.mutate(getFunctionName(ref), args),
  };
}

const wordsIn = (locale: "ar" | "en") => ({
  locale,
  isRtl: locale === "ar",
  t: (key: string) => (dictionaries[locale] as Record<string, string>)[key] ?? key,
});
export const useEnglish = () => wordsIn("en");
export const useWords = () => wordsIn(mock.locale);

export const FEED = "approvalFeed:waiting";
export const DECIDED = "approvalFeed:decided";
export const PRICES ="approvals:listPendingApprovals";
export const REFUNDS = "retainedCreditRefunds:listRetainedCreditRefundApprovalQueue";
export const BALANCES = "cashBalanceViews:listCashBalancePendingApprovals";
export const EDITS = "vehicleEdits:listPending";
export const NO_COST_LIST = "cashDealCloseout:listPendingNoCostConfirmations";

export const orgId = "org1" as OrgId;
export const request = (kind: Request["kind"], id: string, more: Partial<Request> = {}): Request =>
  ({ kind, id, askedAt: Date.now() - 3_600_000, askedByName: "Dana", currency: "JOD", waitsForOther: false, ...more }) as Request;
const car = (id: string) => id as Request["vehicleId"];
export const price = request("PROFIT", "p1", { vehicleLabel: "Kia Sportage", amount: 15400, requestedProfit: 400, minimumProfit: 600 });
export const deposit = request("DEPOSIT", "d1", { customerName: "Layla", amount: 500 });
export const balance = request("CASH_BALANCE", "b1", { vehicleLabel: "Hyundai Tucson", customerName: "Omar", amount: 2500, invoiceAmount: 17900, paidAmount: 15400 });
export const refund = request("REFUND", "r1", { customerName: "Sara", amount: 1250 });
export const edit = request("VEHICLE_EDIT", "e1", { requestType: "UPDATE", vehicleId: car("v4"), vehicleLabel: "Toyota Corolla", amount: 13500 });
export const newCar = request("VEHICLE_EDIT", "e2", { requestType: "CREATE", vehicleLabel: "Nissan Leaf", amount: 14900 });
export const status = request("VEHICLE_STATUS", "s1", { requestType: "RESERVED", vehicleId: car("v5"), vehicleLabel: "Kia Rio" });
export const collection = request("COLLECTION", "l1", { requestType: "REFUND", customerName: "Huda", amount: 300 });
export const noCosts = request("NO_COSTS", "a1", { applicationId: "a1" as Request["applicationId"], declarationVersion: 3, subject: "D-001042" });

/** An answered request, with the time of its answer. */
export const decided = (kind: Request["kind"], id: string, decidedAt: number, more: Partial<Decided> = {}): Decided => ({
  kind,
  id,
  decidedAt,
  askedAt: decidedAt - 3_600_000,
  askedByName: "Dana",
  decidedByName: "Rami",
  outcome: "APPROVED",
  currency: "JOD",
  ...more,
});
/** A page of the history: the last one, wholly read, unless a test says otherwise. */
export const pastPage = (items: Decided[], more: Partial<DecidedPage> = {}): DecidedPage => ({
  items,
  olderThan: null,
  unreadKinds: [],
  ...more,
});

/** What the server says before a test says otherwise. */
export function resetAnswers() {
  mock.mutate.mockReset().mockResolvedValue(null);
  mock.answers.clear();
  mock.locale = "en";
  mock.answers.set(PRICES, [{ _id: "p1", listPrice: 15000, vehicleVin: "VIN1" }]);
  mock.answers.set(REFUNDS, { page: [{ _id: "r1", method: "CASH" }], isDone: true, continueCursor: "" });
  mock.answers.set(BALANCES, { page: [{ approvalId: "b1", decisionMode: "MAY_DECIDE" }], isDone: true, continueCursor: "" });
  mock.answers.set(EDITS, [
    { _id: "e1", payload: { sellingPrice: 13500, color: "Black" }, vehicle: { sellingPrice: 13900, color: "Black" } },
    { _id: "e2", payload: { make: "Nissan", sourceType: "STOCK" }, vehicle: null },
  ]);
  mock.answers.set("deposits:listReceiptBankOptions", { banks: [{ _id: "bank1", currency: "JOD", name: "Sample Bank" }], truncated: false });
}

export const feed = (items: Request[], more: object = {}) => ({ items, cappedKinds: [], unreadKinds: [], ...more });
/** A new answer, pushed by the server. */
export const push = (name: string, value: unknown) =>
  act(() => {
    mock.answers.set(name, value);
    mock.listeners.forEach((again) => again());
  });

/** Every page a request may lead to is open to this person, or none is. */
const DECIDES = { requests: true, deposits: true, carChanges: true };
export const ALL = { deals: true, cars: true, customers: true, money: true, payroll: true, ...DECIDES };
export const NONE = { deals: false, cars: false, customers: false, money: false, payroll: false, ...DECIDES };

type Place = ReturnType<typeof within> | typeof screen;
export const press = (name: string | RegExp, where: Place = screen) => fireEvent.click(where.getByRole("button", { name }));
export const dialog = () => within(screen.getByRole("dialog"));
export const send = async (name: string | RegExp) => {
  await act(async () => press(name, dialog()));
};
export const type = (text: string) => fireEvent.change(dialog().getByRole("textbox"), { target: { value: text } });
/** Without the non-breaking space inside an amount, and the marks that keep a value apart from its sentence. */
export const page = () => (document.body.textContent ?? "").replaceAll("\u00a0", " ").replace(/[\u2068\u2069]/g, "");
/** A value in a button's words is kept apart from their direction by U+2068. */
export const APPROVE_PRICE = /^Approve \u206815,400/;
