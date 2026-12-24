import { getFunctionName } from "convex/server";
import { vi } from "vitest";
import type { Customer, CustomerId, ListFacts, Totals } from "@/components/customers/customerView";
import type { Id } from "@/convex/_generated/dataModel";
import type { PERMISSIONS } from "@/lib/permissions";

/** The customers page over an invented server. Only Convex and the address are replaced. */
export const ORG = "org-a" as Id<"organizations">;
type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];
export const ALL: Permission[] = [
  "view:customers", "view:finance", "view:sales", "create:customers", "edit:customers", "delete:customers",
];
type Args = Record<string, unknown>;
/** What a read answers. An Error is a failed read, and undefined one that has not answered. */
type Answer = (args: Args) => unknown;

export const server = {
  permissions: ALL as string[],
  address: "",
  list: { results: [] as Customer[] | Error, status: "Exhausted" },
  answers: {} as Record<string, Answer>,
  writes: {} as Record<string, (args: Args) => Promise<unknown>>,
  asked: [] as { name: string; args: Args }[],
  written: [] as { name: string; args: Args }[],
  loadMore: vi.fn(),
};

/** The same question gets the same object until a test changes what the server says. */
let held = new Map<string, unknown>();

export function resetServer() {
  Object.assign(server, {
    permissions: ALL, address: "", list: { results: [], status: "Exhausted" }, answers: {}, writes: {}, asked: [], written: [],
  });
  server.loadMore.mockReset();
  router.push.mockReset();
  router.replace.mockReset();
  held = new Map();
}

/** What the server says to a question. The same question gets the same object, until `forget`. */
function readOf(ref: never, args: Args): unknown {
  const name = getFunctionName(ref);
  const key = `${name} ${JSON.stringify(args)}`;
  if (!held.has(key)) {
    server.asked.push({ name, args });
    held.set(key, answer(name, args));
  }
  return held.get(key);
}

function answer(name: string, args: Args) {
  if (name === "organizations:listMine") return [{ _id: ORG, name: "Synthetic Dealer" }];
  if (name === "memberships:getMyMembership") return { roleName: "Synthetic role", permissions: server.permissions };
  if (name in server.answers) return server.answers[name](args);
  return name === "orgCustomFields:list" ? [] : null;
}

export const convexReact = {
  useConvexAuth: () => ({ isAuthenticated: true }),
  /** A read that is asked for once, when a button is pressed. */
  useConvex: () => ({
    query: async (ref: never, args: Args) => {
      const said = await readOf(ref, args);
      if (said instanceof Error) throw said;
      return said;
    },
  }),
  useQuery: (ref: never, args: Args | "skip") => {
    if (args === "skip") return undefined;
    const said = readOf(ref, args);
    if (said instanceof Error) throw said;
    return said;
  },
  /** Hands a failure back as a value, as Convex does. */
  useQueries: (queries: Record<string, { query: never; args: Args }>) =>
    Object.fromEntries(Object.entries(queries).map(([key, { query, args }]) => [key, readOf(query, args)])),
  usePaginatedQuery: () => {
    if (server.list.results instanceof Error) throw server.list.results;
    return { results: server.list.results, status: server.list.status, loadMore: server.loadMore };
  },
  useMutation: (ref: never) => (args: Args) => {
    const name = getFunctionName(ref);
    server.written.push({ name, args });
    return server.writes[name]?.(args) ?? Promise.resolve(null);
  },
  useAction: () => () => Promise.resolve(null),
};
/** Where the page asked to go. */
export const router = { push: vi.fn(), replace: vi.fn() };
export const nextNavigation = {
  useParams: () => ({ orgId: ORG }),
  usePathname: () => `/${ORG}/customers`,
  useSearchParams: () => new URLSearchParams(server.address),
  useRouter: () => router,
};

export const asked = (name: string) => server.asked.filter((one) => one.name === name).map(({ args }) => args);
export const written = (name: string) => server.written.filter((one) => one.name === name).map(({ args }) => args);

/** Every read is answered again. */
export const forget = () => { held = new Map(); };

export const id = (name: string) => name as CustomerId;
export const customer = (name: string, more: Partial<Customer> = {}): Customer => ({
  _id: id(name),
  _creationTime: 1,
  orgId: ORG,
  firstName: name,
  lastName: "Synthetic",
  phone: "0790000001",
  ...more,
});

type Row = ListFacts["rows"][number];
export const owes = (amount: number, late = 0, complete = true): NonNullable<Row["owed"]> => ({
  amount, late, complete, count: amount > 0 ? 1 : 0, collections: 0, invoices: amount,
});
export const noDeal: Row["deal"] = { open: null, more: 0, complete: true };
export const openDeal = (more: Partial<NonNullable<NonNullable<Row["deal"]>["open"]>> = {}): Row["deal"] => ({
  open: {
    kind: "SALE", id: "sale-1" as Id<"sales">, status: "ACTIVE", open: true,
    vehicle: "2020 Synthetic Car", moreVehicles: 0, dealNumber: 41, ...more,
  } as NonNullable<NonNullable<Row["deal"]>["open"]>,
  more: 0,
  complete: true,
});

/** Answers `customerFacts.forList` from one table. A customer who is not in it is left out, as the server does. */
export const factsOf = (table: Record<string, Omit<Row, "customerId">>): Answer => ({ customerIds }) => ({
  currency: "JOD",
  complete: true,
  rows: (customerIds as CustomerId[]).filter((one) => one in table).map((one) => ({ customerId: one, ...table[one] })),
});

export const totalsOf = (customers: number, owing?: Partial<NonNullable<Totals["owing"]>>): Answer => () => ({
  currency: "JOD",
  customers,
  ...(owing && { owing: { ...owes(0), customers: 0, top: [], ...owing } }),
});
