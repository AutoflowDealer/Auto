/**
 * A synthetic dealership that customers owe money, and its server. Test-only. It loads no component: a test replaces
 * convex/react with it, and a component would ask for convex/react while that is being made.
 */
import { vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { DEFAULT_ROLE_TEMPLATES } from "@/convex/utils/permissions";
import type { Owing, PersonDebts, Totals } from "../useDuesReads";

/** Noon in Amman on 24 December 2026. */
export const NOW = Date.UTC(2026, 11, 24, 9);
/** Midnight UTC of a day of December 2026, as due dates are kept. */
export const december = (day: number) => Date.UTC(2026, 11, day);

type Person = Owing["top"][number];
type Item = PersonDebts["items"][number];

const idOf = (name: string) => `customer-${name.split(" ")[0].toLowerCase()}` as Id<"customers">;
export const person = (name: string, amount: number, late = 0): Person => ({ customerId: idOf(name), name, amount, late });
/** As the server orders them: the most late first, then the largest. */
export const PEOPLE: Person[] = [
  person("Omar Khalil", 3_100, 1_250),
  person("Rania Haddad", 600, 600),
  person("Aida Nassar", 9_800),
  person("Hani Saleh", 2_400),
];
export const owing = (more: Partial<Owing> = {}): Owing => ({
  amount: 15_900, late: 1_850, count: 9, collections: 13_900, invoices: 2_000, complete: true, customers: 4, top: PEOPLE, ...more,
});
export const totals = (more: Partial<Owing> = {}): Totals => ({ currency: "JOD", customers: 40, owing: owing(more) });

export const item = (more: Partial<Item> = {}): Item => ({
  source: "COLLECTIONS",
  receivableId: "debt-late" as Id<"receivables">,
  title: "Instalment",
  dueDate: december(12),
  outstandingAmount: 250,
  late: true,
  installmentNumber: 3,
  totalInstallments: 12,
  vehicle: "2021 Kia Sportage",
  ...more,
});
export const invoice = (more: Partial<Item> = {}): Item => ({
  source: "INVOICE", title: "INV-000417", dueDate: december(30), outstandingAmount: 2_000, late: false, vehicle: null, ...more,
});
export const debtsOf = (items: Item[], more: Partial<PersonDebts> = {}) => ({
  currency: "JOD",
  owed: {
    amount: items.reduce((sum, { outstandingAmount }) => sum + outstandingAmount, 0),
    late: 0, count: items.length, collections: 0, invoices: 0, complete: true, items, ...more,
  },
  deals: { rows: [], complete: true },
});
export const OMAR = [
  item(),
  item({ receivableId: "debt-today" as Id<"receivables">, title: "Second debt", dueDate: december(24), outstandingAmount: 850, late: false, installmentNumber: undefined, totalInstallments: undefined, vehicle: null }),
  invoice(),
];
export const recorded = (more: Record<string, unknown> = {}) => ({
  _id: "row-open", _creationTime: NOW, orgId: "org-a", customerId: "customer-omar", customerName: "Omar Khalil", title: "Instalment 3 of 12",
  sourceType: "INTERNAL_INSTALLMENT", status: "OPEN", originalAmount: 400, outstandingAmount: 250, dueDate: december(12), vehicleLabel: "2021 Kia Sportage",
  vehicleId: "car-1", ...more,
});

const roleOf = (name: string) => [...DEFAULT_ROLE_TEMPLATES.find((role) => role.name === name)!.permissions] as string[];
export const ACCOUNTANT = [...roleOf("ACCOUNTANT"), "view:settings"];
export const LOOKS_ONLY = ACCOUNTANT.filter((permission) => !/^(manage|confirm):/.test(permission));

type Args = Record<string, unknown>;
export const TOTALS = "customerFacts:totals";
export const DEBTS = "customerFacts:forCustomer";
export const RECORDED = "collections:listReceivables";
/** What a dealership has stored that never changed its settings (convex/orgSettings.ts). The symbol is not a currency code. */
const SETTINGS = { currency: "JOD", currencySymbol: "د.أ", timezone: "Asia/Amman" };
export const server = {
  permissions: ACCOUNTANT,
  /** The stored settings, or null for a dealership that stored none. */
  settings: SETTINGS as typeof SETTINGS | null,
  /** What each read answers: a value, an Error it fails with, undefined while it is read, or a function of what was asked. */
  answers: {} as Record<string, unknown>,
  /** Every read that was asked for, with what it was asked. */
  asked: [] as { name: string; args: Args }[],
  sent: [] as { name: string; args: Args }[],
  /** What a command does. It succeeds unless a test says otherwise. */
  command: vi.fn<(name: string) => Promise<unknown>>(),
};
/** Convex hands back the same object until the answer changes, and so does this. */
const kept = new Map<string, unknown>();
/** Lets the reads that are functions answer again. */
export const forget = () => kept.clear();
function answer(name: string, args: Args) {
  server.asked.push({ name, args });
  const known = server.answers[name];
  if (typeof known !== "function") return known;
  const key = name + JSON.stringify(args);
  if (!kept.has(key)) kept.set(key, known(args));
  return kept.get(key);
}
function orThrow(value: unknown) {
  if (value instanceof Error) throw value;
  return value;
}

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
  const read = (ref: never, args: Args) => {
    const name = getFunctionName(ref);
    if (name === "memberships:getMyMembership") return { userId: "me", isSystemOwnerRole: false, permissions: server.permissions };
    if (name === "orgSettings:get") return server.permissions.includes("view:settings") ? server.settings : null;
    return name in server.answers ? answer(name, args) : (shell[name] ?? null);
  };
  return {
    useConvexAuth: () => ({ isAuthenticated: true, isLoading: false }),
    useConvex: () => ({ query: vi.fn() }),
    useQuery: (ref: never, args: Args | "skip") => (args === "skip" ? undefined : orThrow(read(ref, args))),
    useQueries: (asked: Record<string, { query: never; args: Args }>) =>
      Object.fromEntries(Object.entries(asked).map(([key, { query, args }]) => [key, read(query, args)])),
    usePaginatedQuery: (ref: never, args: Args | "skip", { initialNumItems }: { initialNumItems: number }) => {
      const name = getFunctionName(ref);
      const nothing = { results: [], status: "Exhausted", loadMore: vi.fn() };
      if (args === "skip" || !(name in server.answers)) return nothing;
      const page = orThrow(answer(name, { ...args, initialNumItems }));
      return page === undefined ? { ...nothing, status: "LoadingFirstPage" } : { ...nothing, ...(page as object) };
    },
    useMutation: (ref: never) => (args: Args) => {
      server.sent.push({ name: getFunctionName(ref), args });
      return server.command(getFunctionName(ref));
    },
    useAction: () => vi.fn(),
  };
}

/** A usual day: two people late, two not, and one person's debts for whoever is opened. */
export function usualDay() {
  server.permissions = ACCOUNTANT;
  server.settings = SETTINGS;
  server.asked = [];
  server.sent = [];
  server.command.mockReset().mockResolvedValue("done");
  forget();
  server.answers = {
    [TOTALS]: totals(),
    [DEBTS]: () => debtsOf(OMAR),
    [RECORDED]: { results: [recorded()], status: "Exhausted" },
    "collections:listReceivablesDueBetween": [],
    "collections:listReceiptBankOptions": { banks: [], truncated: false },
  };
}
export const askedFor = (name: string) => server.asked.filter((one) => one.name === name).map(({ args }) => args);
