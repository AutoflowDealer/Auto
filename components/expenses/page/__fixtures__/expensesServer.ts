/**
 * A synthetic dealership that spends money, and its server. Test-only. It loads no component: a test replaces
 * convex/react with it, and a component would ask for convex/react while that is being made.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { DEFAULT_ROLE_TEMPLATES } from "@/convex/utils/permissions";
import type { Expense } from "../expenseView";

/** Noon in Amman on 24 December 2026. */
export const NOW = Date.UTC(2026, 11, 24, 9);
/** Midnight UTC of a day of 2026, as the server keeps the day of an expense. */
export const day = (month: number, date: number) => Date.UTC(2026, month - 1, date);

let recordedAt = 0;
/** One row as `expenses.list` answers it. A later one was recorded later. */
export const expense = (id: string, more: Partial<Expense> = {}): Expense => ({
  _id: id as Id<"expenses">,
  _creationTime: (recordedAt += 1),
  orgId: "org-a" as Id<"organizations">,
  title: "Showroom rent",
  amount: 800,
  date: day(11, 1),
  category: "RENT",
  status: "PAID",
  paymentMethod: "CASH",
  vehicleSummary: null,
  payerName: null,
  ...more,
});
const CAR = { vehicleId: "car-1" as Id<"vehicles">, vehicleSummary: "2021 Kia Sportage - KNAPB81ABM7012345" };

export const RENT = expense("rent", { vendor: "Building owner", paymentMethod: "BANK_TRANSFER", bankAccountId: "bank-1" as Id<"bankAccounts"> });
export const BRAKES = expense("brakes", {
  ...CAR, title: "Brake pads", amount: 316.854, taxAmount: 43.704, date: day(11, 20), category: "REPAIR", vendor: "Al-Aman garage",
  payerId: "user-2" as Id<"users">, payerName: "Sami", notes: "Front wheels only",
});
export const POWER = expense("power", {
  title: "Electricity", amount: 95.5, date: day(12, 5), category: "UTILITIES", status: "PENDING", vendor: "Power company", paymentMethod: undefined,
});
export const ADS = expense("ads", { title: "Website for a year", amount: 1_200, date: day(12, 10), category: "MARKETING", isPrepaid: true, amortizationMonths: 12 });
export const TOWING = expense("towing", { ...CAR, title: "Tow truck", amount: 45, date: day(11, 28), category: "TRANSPORT", status: "PENDING", paymentMethod: undefined });
/** As the server answers them: in the order they were recorded, which is not the order of their days. */
export const ROWS = [RENT, BRAKES, POWER, ADS, TOWING];
export const many = (count: number, more: (index: number) => Partial<Expense> = () => ({})) =>
  Array.from({ length: count }, (_, index) => expense(`many-${index}`, { title: `Expense ${index}`, date: day(1, 1) + index * 86_400_000, ...more(index) }));

const roleOf = (name: string) => [...DEFAULT_ROLE_TEMPLATES.find((role) => role.name === name)!.permissions] as string[];
export const MANAGER = roleOf("MANAGER");
export const ACCOUNTANT = [...roleOf("ACCOUNTANT"), "view:settings"];
/** Records, pays, deletes and undoes. */
export const SENIOR = [...roleOf("SENIOR_ACCOUNTANT"), "view:settings"];
export const without = (permissions: readonly string[], ...names: string[]) => permissions.filter((one) => !names.includes(one));

export type Args = Record<string, unknown>;
export const LIST = "expenses:list";
export const BANKS = "expenses:listPaymentBankOptions";
export const CARS = "vehicles:listAll";
export const TEAM = "memberships:list";
/** The dealership's currency for someone who may not read its settings. */
export const CURRENCY = "manualJournalCurrency:getManualJournalOrgCurrency";
/** What a dealership has stored that never changed its settings (convex/orgSettings.ts). The symbol is not a currency code. */
export const SETTINGS = { currency: "JOD", currencySymbol: "د.أ", timezone: "Asia/Amman" };

export const server = {
  permissions: SENIOR,
  /** Undefined while they are read. */
  settings: SETTINGS as typeof SETTINGS | undefined,
  /** The address after its question mark. */
  search: "",
  /** The pages of expenses, an Error the read fails with, or undefined while the first page is read. */
  pages: [ROWS] as Expense[][] | Error | undefined,
  /** The page that never arrives, when there is one. */
  stuckAt: null as number | null,
  /** What the other reads answer: a value, an Error, or undefined while it is read. */
  answers: {} as Record<string, unknown>,
  /** What the list was asked for, each time it changed. */
  asked: [] as { args: Args; first: number }[],
  more: vi.fn<(count: number) => void>(),
  sent: [] as { name: string; args: Args }[],
  /** What a command does. It succeeds unless a test says otherwise. */
  command: vi.fn<(name: string) => Promise<unknown>>(),
};

function orThrow(value: unknown) {
  if (value instanceof Error) throw value;
  return value;
}

const readers = new Set<() => void>();
let answered = 0;
/** Tells whoever reads that the server's answers changed, as convex/react does it: the reader itself, not its parent. */
export function announce() {
  answered += 1;
  for (const hear of readers) hear();
}
const listen = (hear: () => void) => {
  readers.add(hear);
  return () => readers.delete(hear);
};
const useAnswers = () => useSyncExternalStore(listen, () => answered);

/** Page after page, with "LoadingMore" in between, as convex/react does it. Null when another list is asked for. */
function useExpenseList(args: Args | null, first: number) {
  const pages = args ? (orThrow(server.pages) as Expense[][] | undefined) : undefined;
  const [asked, setAsked] = useState(1);
  const [taken, setTaken] = useState(1);
  const key = args && JSON.stringify(args);
  useEffect(() => {
    if (key) server.asked.push({ args: JSON.parse(key) as Args, first });
  }, [key, first]);
  if (!pages && asked + taken !== 2) {
    // The list starts over: what was read is gone.
    setAsked(1);
    setTaken(1);
  }
  const arrives = asked > taken && server.stuckAt !== asked;
  useEffect(() => {
    if (!arrives) return;
    const timer = setTimeout(() => setTaken(asked), 0);
    return () => clearTimeout(timer);
  }, [arrives, asked]);
  const results = useMemo(() => pages?.slice(0, taken).flat() ?? [], [pages, taken]);
  const [loadMore] = useState(() => (count: number) => {
    server.more(count);
    setAsked((before) => before + 1);
  });
  if (!args) return null;
  let status = "CanLoadMore";
  if (!pages) status = "LoadingFirstPage";
  else if (asked > taken) status = "LoadingMore";
  else if (taken >= pages.length) status = "Exhausted";
  return { results, status, loadMore };
}

const NOTHING = { results: [], status: "Exhausted", loadMore: () => {} };

export async function convexReact() {
  const { getFunctionName } = await import("convex/server");
  const shell: Record<string, unknown> = {
    "organizations:listMine": [{ _id: "org-a", name: "Sample Dealer", role: "OWNER" }],
    "users:getMe": { _id: "me", name: "Sample" },
    "directMessages:listConversations": [],
    "directMessages:getUnreadCount": 2,
    "notifications:unreadCount": 2,
    "approvalFeed:waitingCount": { count: 3, more: false, unread: false },
    "approvals:countPending": 3,
  };
  const read = (ref: never) => {
    const name = getFunctionName(ref);
    if (name === "memberships:getMyMembership") return { userId: "me", isSystemOwnerRole: false, permissions: server.permissions };
    if (name === "orgSettings:get") return server.permissions.includes("view:settings") ? server.settings : null;
    if (name === CURRENCY && !(name in server.answers)) return server.settings?.currency;
    return name in server.answers ? server.answers[name] : (shell[name] ?? null);
  };
  return {
    useConvexAuth: () => ({ isAuthenticated: true, isLoading: false }),
    useConvex: () => ({ query: vi.fn() }),
    useQuery: (ref: never, args: Args | "skip") => {
      useAnswers();
      return args === "skip" ? undefined : orThrow(read(ref));
    },
    usePaginatedQuery: (ref: never, args: Args | "skip", { initialNumItems }: { initialNumItems: number }) => {
      useAnswers();
      const name = getFunctionName(ref);
      const expenses = useExpenseList(name === LIST && args !== "skip" ? args : null, initialNumItems);
      return expenses ?? orThrow(server.answers[name]) ?? NOTHING;
    },
    // A failure is handed back here, not thrown.
    useQueries: (asked: Record<string, { query: never }>) => {
      useAnswers();
      return Object.fromEntries(Object.entries(asked).map(([key, { query }]) => [key, read(query)]));
    },
    useMutation: (ref: never) => (args: Args) => {
      server.sent.push({ name: getFunctionName(ref), args });
      return server.command(getFunctionName(ref));
    },
    useAction: () => vi.fn(),
  };
}

export const SOURCED = { _id: "car-9", year: 2023, make: "Toyota", model: "Camry", vin: "JTNB11HK1P3000009", sourceType: "SOURCED", sourcedSupplierId: "supplier-1", sourcedFromName: "Car Supplier" };

/** A usual day: five expenses, two of them not paid, one page. */
export function usualDay() {
  server.permissions = SENIOR;
  server.settings = SETTINGS;
  server.search = "";
  server.pages = [ROWS];
  server.stuckAt = null;
  server.asked = [];
  server.sent = [];
  server.more.mockReset();
  server.command.mockReset().mockResolvedValue("done");
  server.answers = {
    [CARS]: [{ _id: "car-1", year: 2021, make: "Kia", model: "Sportage", vin: "KNAPB81ABM7012345", sourceType: "OWNED" }, SOURCED],
    [BANKS]: { banks: [{ _id: "bank-1", name: "Main bank", currency: "JOD" }, { _id: "bank-2", name: "Second bank", currency: "JOD" }], truncated: false },
    "memberships:list": { ...NOTHING, results: [{ userId: "user-2", userName: "Sami" }, { userId: "user-3", userName: "Lina" }] },
    "suppliers:list": { page: [{ _id: "garage-1", displayName: "Al-Aman garage", status: "ACTIVE" }] },
  };
}
