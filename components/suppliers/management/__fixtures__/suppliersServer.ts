import type { FunctionReturnType } from "convex/server";
import { getFunctionName } from "convex/server";
import { vi } from "vitest";
import type { api } from "@/convex/_generated/api";
import type { Id } from "@/convex/_generated/dataModel";
import type { PERMISSIONS } from "@/lib/permissions";
import type { FullSupplier } from "../SupplierProfileSummary";

/** The supplier pages over an invented server. Only Convex and the address are replaced. */
export const ORG = "org-a" as Id<"organizations">;
export const AT = Date.UTC(2026, 11, 22, 7);
export const TODAY = "2026-12-22";
type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];
export const ALL: Permission[] = ["view:finance", "view:cost_price", "manage:finance"];
type Args = Record<string, unknown>;
/** What a read answers. An Error is a failed read, and undefined one that has not answered. */
type Answer = (args: Args) => unknown;

export const server = {
  permissions: ALL as string[],
  answers: {} as Record<string, Answer>,
  writes: {} as Record<string, (args: Args) => Promise<unknown>>,
  asked: [] as { name: string; args: Args }[],
  written: [] as { name: string; args: Args }[],
  loadMore: vi.fn(),
};
export const router = { push: vi.fn(), replace: vi.fn() };
export const nextNavigation = {
  useParams: () => ({ orgId: ORG }),
  usePathname: () => `/${ORG}/suppliers`,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => router,
};

/** The same question gets the same object until a test changes what the server says. */
let held = new Map<string, unknown>();
/** Every read is answered again. */
export const forget = () => { held = new Map(); };

export function resetServer() {
  Object.assign(server, { permissions: ALL, answers: {}, writes: {}, asked: [], written: [] });
  server.loadMore.mockReset();
  router.push.mockReset();
  router.replace.mockReset();
  forget();
}

function answer(name: string, args: Args) {
  if (name === "organizations:listMine") return [{ _id: ORG, name: "Synthetic Dealer" }];
  if (name === "memberships:getMyMembership") return { roleName: "Synthetic role", permissions: server.permissions };
  if (name in server.answers) return server.answers[name](args);
  if (name === "subscriptions:getMySubscription") return { planDetails: { gates: { accounting: true } } };
  return null;
}
function readOf(ref: never, args: Args): unknown {
  const name = getFunctionName(ref);
  const key = `${name} ${JSON.stringify(args)}`;
  if (!held.has(key)) {
    server.asked.push({ name, args });
    held.set(key, answer(name, args));
  }
  return held.get(key);
}

export const convexReact = {
  useConvexAuth: () => ({ isAuthenticated: true }),
  useQuery: (ref: never, args: Args | "skip") => {
    if (args === "skip") return undefined;
    const said = readOf(ref, args);
    if (said instanceof Error) throw said;
    return said;
  },
  /** Hands a failure back as a value, as Convex does. */
  useQueries: (queries: Record<string, { query: never; args: Args }>) =>
    Object.fromEntries(Object.entries(queries).map(([key, { query, args }]) => [key, readOf(query, args)])),
  usePaginatedQuery: (ref: never, args: Args | "skip") => {
    if (args === "skip") return { results: [], status: "LoadingFirstPage", loadMore: server.loadMore };
    const said = readOf(ref, args);
    if (said instanceof Error) throw said;
    return { ...(said ?? { results: [], status: "Exhausted" }), loadMore: server.loadMore };
  },
  useMutation: (ref: never) => (args: Args) => {
    const name = getFunctionName(ref);
    server.written.push({ name, args });
    return server.writes[name]?.(args) ?? Promise.resolve(null);
  },
  useAction: () => () => Promise.resolve(null),
};

export const asked = (name: string) => server.asked.filter((one) => one.name === name).map(({ args }) => args);
export const written = (name: string) => server.written.filter((one) => one.name === name).map(({ args }) => args);

export const NAMES = "suppliers:listForManagement";
export const SEARCH = "suppliers:searchForManagement";
export const BALANCES = "supplierBalances:list";
export const GET = "suppliers:get";
export const OPEN_ACCOUNTS = "supplierStatement:outstanding";
export const SETTLED = "supplierStatement:settled";
export const BOOKS = "supplierStatement:paymentsReconciliation";
export const CARS = "supplierRelationships:vehicles";
export const PAYABLE = "sourcingPayables:get";
export const BANKS = "sourcingPayables:listPaymentBankOptions";
export const PAY = "sourcingPayables:markPaid";

// The list
type BalanceRow = FunctionReturnType<typeof api.supplierBalances.list>["page"][number];
type BalanceCurrency = BalanceRow["currencies"][number];
type Named = FunctionReturnType<typeof api.suppliers.listForManagement>["page"][number];

export const named = (name: string, more: Partial<Named> = {}): Named =>
  ({ _id: name.toLowerCase(), displayName: name, status: "ACTIVE", ...more }) as Named;
export const side = (more: Partial<BalanceCurrency> = {}): BalanceCurrency => ({
  currency: "JOD", payableMinor: 0, receivableMinor: 0, netMinor: 0, overduePayableMinor: 0, overdueReceivableMinor: 0,
  disputedPayableMinor: 0, disputedReceivableMinor: 0, oldestDueDate: null, ...more,
});
export const account = (name: string, currencies: BalanceCurrency[] = [], complete = true): BalanceRow =>
  ({ supplierId: name.toLowerCase(), supplier: name, currencies, complete }) as BalanceRow;

/** Answers `listForManagement` by status, as the server filters. */
export const namesOf = (rows: Named[], status = "Exhausted"): Answer => (args) => ({
  results: args.status ? rows.filter((row) => row.status === args.status) : rows,
  status,
});
/** Answers `supplierBalances.list` five accounts at a time, the cursor being where the next five start. */
export const balancesOf = (rows: BalanceRow[]): Answer => ({ cursor }) => {
  const start = Number(cursor ?? 0);
  const isDone = start + 5 >= rows.length;
  const page = rows.slice(start, start + 5);
  return { page, isDone, continueCursor: isDone ? "" : String(start + 5), complete: cursor === null && isDone && page.every((row) => row.complete) };
};
export const list = (names: Named[], balances: BalanceRow[]) =>
  Object.assign(server.answers, { [NAMES]: namesOf(names), [BALANCES]: balancesOf(balances) });

// One supplier
type Statement = FunctionReturnType<typeof api.supplierStatement.outstanding>;
export type OpenRow = Statement["payable"]["rows"][number];
type Section = Statement["payable"];

export const supplier = (more: Partial<FullSupplier> = {}): FullSupplier => ({
  _id: "bloom" as FullSupplier["_id"], displayName: "Bloom Motors", status: "ACTIVE", contact: { phone: "0790000001" }, version: 3, revision: 3,
  aliases: [], ...more,
});
export const owed = (id: string, outstandingMinor: number, more: Partial<OpenRow> = {}): OpenRow =>
  ({
    kind: "PAYABLE", id, currency: "JOD", outstandingMinor, disputedMinor: 0, dueAt: null, dueDate: null, rule: "AGREED_DATE",
    explanation: "The agreed day", daysOverdue: null, bucket: "CURRENT",
    context: {
      role: "AP", counterparty: "Bloom Motors", occurredAt: AT - 9 * 86_400_000,
      source: { kind: "VEHICLE", label: `Car of ${id}`, href: `/${ORG}/inventory/${id}` },
    },
    ...more,
  }) as OpenRow;
export const theirs = (id: string, outstandingMinor: number, more: Partial<OpenRow> = {}): OpenRow =>
  owed(id, outstandingMinor, { kind: "RECEIVABLE", context: { ...owed(id, 0).context, role: "AR" }, ...more });

/** One side as the server totals it: by currency, the late amount being that of the rows past their day. */
export function sectionOf(rows: OpenRow[], more: Partial<Section> = {}): Section {
  const totals = new Map<string, Section["totals"][number]>();
  for (const row of rows) {
    const total = totals.get(row.currency) ?? { currency: row.currency, grossMinor: 0, disputedMinor: 0, overdueMinor: 0 };
    totals.set(row.currency, {
      ...total,
      grossMinor: total.grossMinor + row.outstandingMinor,
      disputedMinor: total.disputedMinor + row.disputedMinor,
      overdueMinor: total.overdueMinor + ((row.daysOverdue ?? 0) > 0 ? row.outstandingMinor : 0),
    });
  }
  return { rows, totals: [...totals.values()], complete: true, ...more };
}
export const statement = (payable: Section, receivable: Section = sectionOf([])) => ({ supplierId: "bloom", payable, receivable }) as Statement;

/** The payable behind an open account, waiting for its payment. */
export const payable = (more: Record<string, unknown> = {}) => ({
  _id: "pay-1", orgId: ORG, status: "PENDING", currency: "JOD", amountDue: 9500, vatReclassAllowed: false, vehicle: null, sale: null, customerName: null, ...more,
});

/** One supplier to whom one late amount is owed. */
export function usualSupplier() {
  Object.assign(server.answers, {
    [GET]: () => supplier(),
    [OPEN_ACCOUNTS]: () => statement(sectionOf([owed("pay-1", 9_500_000, { dueDate: "2026-12-12", daysOverdue: 10 })])),
    [SETTLED]: () => ({
      supplierId: "bloom",
      payable: { rows: [], totals: [], complete: true, unverifiedCount: 0 },
      receivable: { rows: [], totals: [], complete: true, unverifiedCount: 0 },
    }),
    [PAYABLE]: () => payable(),
    [BANKS]: () => ({ banks: [{ _id: "bank-1", name: "Synthetic Bank", currency: "JOD" }], truncated: false }),
  });
}
