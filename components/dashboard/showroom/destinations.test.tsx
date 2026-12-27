import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import DashboardPage from "@/app/(dashboard)/[orgId]/dashboard/page";
import LeadsPage from "@/app/(dashboard)/[orgId]/leads/page";
import SalesHomePage from "@/app/(dashboard)/[orgId]/sales/page";
import VehiclesPage from "@/app/(dashboard)/[orgId]/vehicles/page";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { showroomLinks } from "./links";

/** Where the dashboard's links land: the addresses are opened on the real pages. */
const DAY = 86_400_000;
const state = vi.hoisted(() => ({
  search: "",
  roleName: "Synthetic role",
  permissions: [] as string[],
  answers: {} as Record<string, unknown>,
  pages: {} as Record<string, { results: unknown[]; status: string }>,
  loadMore: [] as number[],
  replaced: [] as string[],
  mutations: [] as unknown[],
  redraw: () => {},
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const call = (args: unknown) => { state.mutations.push(args); return Promise.resolve(null); };
  return {
    useConvexAuth: () => ({ isAuthenticated: true }),
    useQuery: (ref: never, args: unknown) => {
      if (args === "skip") return undefined;
      const name = getFunctionName(ref);
      if (name === "organizations:listMine") return [{ _id: "org-a", name: "Synthetic Dealer" }];
      if (name === "memberships:getMyMembership") return { roleName: state.roleName, permissions: state.permissions };
      return name in state.answers ? state.answers[name] : null;
    },
    // Nobody waits for a reply, and the server counted no quiet lead: both beside what these tests are about.
    useQueries: (asked: object) => ({
      ...("rows0" in asked && { rows0: state.answers["vehicleStock:rows"] }),
      ...("waiting" in asked && { waiting: { complete: true, leads: [] } }),
      ...("quiet" in asked && { quiet: { activeCount: 0, quietCount: 0, unassignedQuietCount: 0, longestQuietDays: null, complete: true } }),
    }),
    usePaginatedQuery: (ref: never) => ({
      ...(state.pages[getFunctionName(ref)] ?? { results: [], status: "Exhausted" }),
      loadMore: (count: number) => { state.loadMore.push(count); },
    }),
    useMutation: () => call,
    useAction: () => call,
    useConvex: () => ({ query: async () => null }),
  };
});
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a",
  useSearchParams: () => new URLSearchParams(state.search),
  useRouter: () => router,
}));
vi.mock("@/components/sales/SalesWizard", () => ({
  SalesWizard: ({ paymentType, onClose }: { paymentType: string | null; onClose: () => void }) => (
    <div role="region" aria-label="wizard" data-type={String(paymentType)}>
      <button onClick={onClose}>close wizard</button>
    </div>
  ),
}));
const router = vi.hoisted(() => ({
  push: () => {},
  replace: (href: string) => {
    state.replaced.push(href);
    state.search = href.split("?")[1] ?? "";
    state.redraw();
  },
}));

function open(Page: () => React.ReactNode, href?: string) {
  state.search = href?.split("?")[1]?.split("#")[0] ?? "";
  const page = () => <OrgProvider><LanguageProvider><Page /></LanguageProvider></OrgProvider>;
  // The router may answer while the first render is still running, so it redraws just after.
  state.redraw = () => queueMicrotask(() => act(() => view.rerender(page())));
  const view = render(page());
  return { ...view, redraw: () => view.rerender(page()) };
}
const wizard = () => screen.queryByRole("region", { name: "wizard" });

beforeEach(() => {
  Object.assign(state, { roleName: "Synthetic role", permissions: [], answers: {}, pages: {}, loadMore: [], replaced: [], mutations: [] });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test("the dashboard's New sale names no way to pay: the wizard asks", () => {
  expect(showroomLinks.newSale("org-a")).toBe("/org-a/sales?new=sale");
});

test.each([
  ["sale", "null"],
  ["cash", "CASH"],
  ["installment", "INSTALLMENT"],
] as const)("?new=%s opens the wizard once and writes nothing", async (kind, type) => {
  state.permissions = ["view:sales", "create:sales"];
  open(SalesHomePage, `/org-a/sales?new=${kind}`);
  expect(wizard()?.getAttribute("data-type")).toBe(type);
  await act(async () => {});
  // The address is cleaned while the wizard stays open, so going back finds the plain page.
  expect(state.replaced).toEqual(["/org-a/sales"]);
  expect(wizard()).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "close wizard" }));
  await act(async () => {});
  expect(wizard()).toBeNull();
  expect(state.mutations).toEqual([]);
});

test("a New sale address opens nothing for someone who may not record a sale", async () => {
  state.permissions = ["view:sales"];
  open(SalesHomePage, "/org-a/sales?new=cash");
  expect(wizard()).toBeNull();
  await act(async () => {});
  expect(wizard()).toBeNull();
  expect(state.replaced).toEqual(["/org-a/sales"]);
});

test("New sale waits for the dealership's settings before it opens", () => {
  state.permissions = ["view:sales", "create:sales"];
  state.answers["orgSettings:get"] = undefined;
  const page = open(SalesHomePage, "/org-a/sales?new=cash");
  expect(wizard()).toBeNull();
  state.answers["orgSettings:get"] = null;
  page.redraw();
  expect(wizard()).toBeTruthy();
});

test.each([
  ["an unknown type", "/org-a/sales?new=lease", {}],
  ["no way to pay switched on", "/org-a/sales?new=sale", { "orgSettings:get": { enabledPaymentTypes: [] } }],
])("New sale with %s opens nothing", async (_case, href, answers) => {
  state.permissions = ["view:sales", "create:sales"];
  state.answers = answers;
  open(SalesHomePage, href);
  await act(async () => {});
  expect(wizard()).toBeNull();
  expect(state.replaced).toEqual(["/org-a/sales"]);
  expect(state.mutations).toEqual([]);
});

// SCRUM-1255: these opened nothing before. The wizard itself now asks what the page could not decide.
test.each([
  ["a switched-off type asks how they pay", { "orgSettings:get": { enabledPaymentTypes: ["INSTALLMENT"] } }, "null"],
  ["an unfinished sale of the other type asks inside", {
    "wizardDrafts:getMyDraft": { paymentType: "INSTALLMENT", currentStep: 2, wizardData: {}, savedAt: 1 },
  }, "CASH"],
])("a cash link with %s", async (_case, answers, type) => {
  state.permissions = ["view:sales", "create:sales"];
  state.answers = answers;
  open(SalesHomePage, "/org-a/sales?new=cash");
  await act(async () => {});
  expect(wizard()?.getAttribute("data-type")).toBe(type);
  expect(state.mutations).toEqual([]);
});

const lead = (id: string, days: number) => ({
  _id: id, _creationTime: Date.now() - days * DAY, updatedAt: Date.now() - days * DAY, orgId: "org-a",
  stage: "NEW", source: "WALK_IN", contactName: id, customerName: id, name: id,
});

test("the quiet leads link shows only quiet leads and keeps loading until none can be missed", () => {
  state.permissions = ["view:leads"];
  state.pages["leads:list"] = { results: [lead("Fresh Lead", 1), lead("Silent Lead", 30)], status: "CanLoadMore" };
  open(LeadsPage, showroomLinks.quietLeads("org-a"));
  // The panel on top still counts everyone; the list under it is what the link narrows.
  const list = within(screen.getByRole("region", { name: "Everyone who has not bought yet" }));
  expect(list.getByText("Silent Lead")).toBeTruthy();
  expect(list.queryByText("Fresh Lead")).toBeNull();
  expect(state.loadMore).toEqual([100]);
});

test("an unknown leads scope opens the whole list, one page at a time", () => {
  state.permissions = ["view:leads"];
  state.pages["leads:list"] = { results: [lead("Fresh Lead", 1), lead("Silent Lead", 30)], status: "CanLoadMore" };
  open(LeadsPage, "/org-a/leads?scope=everything");
  expect(screen.getAllByText("Fresh Lead").length).toBeGreaterThan(0);
  expect(state.loadMore).toEqual([]);
});

const vehicle = (model: string, days: number, extra: object = {}) => ({
  _id: model, _creationTime: Date.now() - days * DAY, make: "Make", model, year: 2025, status: "AVAILABLE", sellingPrice: 1, ...extra,
});

function stockRows(daysById: Record<string, number>) {
  state.answers["vehicleStock:rows"] = {
    cars: Object.entries(daysById).map(([vehicleId, days]) => ({
      vehicleId, stock: { since: Date.now() - days * DAY, basis: "ARRIVED", days }, lastPriceChange: null, waiting: [],
    })),
    notRead: [], waitingComplete: true,
  };
}

test("the stock link lists the counted cars oldest first, consigned ones included, and can be cleared", () => {
  state.permissions = ["view:vehicles"];
  state.pages["vehicles:list"] = {
    results: [
      vehicle("Young", 75),
      vehicle("Forty", 38),
      vehicle("Seventy", 70, { sourceType: "SOURCED" }),
      vehicle("Sold", 80, { status: "SOLD" }),
    ],
    status: "CanLoadMore",
  };
  stockRows({ Young: 3, Forty: 40, Seventy: 70 });
  const { container, redraw } = open(VehiclesPage, showroomLinks.stock("org-a", 39));
  const text = () => container.textContent ?? "";
  // Older pages come last and belong on top, so the rows wait for them.
  // (This stand-in's `loadMore` is new on every render; the real one is stable and ignores a second call.)
  expect([...new Set(state.loadMore)]).toEqual([100]);
  expect(text()).not.toContain("Seventy");
  state.pages["vehicles:list"].status = "Exhausted";
  redraw();
  expect(text()).toContain("In stock for 39 days or more");
  expect(text().indexOf("Seventy")).toBeGreaterThan(-1);
  expect(text().indexOf("Seventy")).toBeLessThan(text().indexOf("Forty"));
  expect(text()).not.toContain("Young");
  fireEvent.click(screen.getByRole("button", { name: "Show every age" }));
  expect(text()).toContain("Young");
  expect(text()).not.toContain("In stock for 39 days or more");
});

test("lists still loading pages by themselves say so instead of none found", () => {
  state.permissions = ["view:leads", "view:vehicles"];
  state.pages["leads:list"] = { results: [lead("Fresh Lead", 1)], status: "LoadingMore" };
  const leads = open(LeadsPage, showroomLinks.quietLeads("org-a"));
  expect(screen.queryByText("Nobody matches.")).toBeNull();
  expect(screen.getByRole("status").textContent).toBe(getDictionary("en").WorkFinding);
  state.pages["leads:list"].status = "Exhausted";
  leads.redraw();
  expect(screen.getByRole("status").textContent).toBe("Nobody matches.");
  cleanup();

  state.pages["vehicles:list"] = { results: [vehicle("Young", 1)], status: "LoadingMore" };
  stockRows({ Young: 1 });
  const vehicles = open(VehiclesPage, showroomLinks.stock("org-a", 39));
  expect(screen.queryByText("No car matches")).toBeNull();
  expect(screen.getByText("Loading inventory...")).toBeTruthy();
  state.pages["vehicles:list"].status = "Exhausted";
  vehicles.redraw();
  expect(screen.getByText("No car matches")).toBeTruthy();
});

test("a saved view with a minimum age loads every page, as the link that made it does", () => {
  Element.prototype.scrollIntoView = vi.fn();
  const saved = {
    id: "old", name: "Old stock", search: "", status: "AVAILABLE", aging: "ALL", minAgeDays: 39, view: "table", sortDir: "asc",
  };
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => (key.endsWith("vehicle-saved-views") ? JSON.stringify([saved]) : key.includes("locale") ? "en" : null),
    setItem: () => {}, removeItem: () => {},
  });
  state.permissions = ["view:vehicles"];
  state.pages["vehicles:list"] = { results: [vehicle("Young", 10), vehicle("Forty", 40)], status: "CanLoadMore" };
  open(VehiclesPage, "/org-a/vehicles");
  expect(state.loadMore).toEqual([]);
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  fireEvent.change(screen.getByLabelText("Saved choices"), { target: { value: "old" } });
  expect(state.loadMore).toEqual([100]);
});

test("the age box names the link's own age, and picking another replaces it", () => {
  state.permissions = ["view:vehicles"];
  state.pages["vehicles:list"] = { results: [vehicle("Young", 10), vehicle("Forty", 40)], status: "Exhausted" };
  stockRows({ Young: 10, Forty: 40 });
  const { container } = open(VehiclesPage, showroomLinks.stock("org-a", 39));
  // The number says how many of the hidden choices are in use: here the age.
  fireEvent.click(screen.getByRole("button", { name: "More 1" }));
  const box = screen.getByLabelText("Days in stock") as HTMLSelectElement;
  const chosen = () => box.selectedOptions[0]?.textContent;
  expect(chosen()).toBe("In stock for 39 days or more");
  fireEvent.change(box, { target: { value: "ALL" } });
  expect(chosen()).toBe("Any time");
  expect(container.textContent).toContain("Young");
  expect(container.textContent).not.toContain("In stock for 39 days or more");
  expect(screen.getByLabelText("How long since it was added")).toBe(box);
});

test.each([
  ["SALES", "sales"],
  ["SALESPERSON", "sales"],
  ["RECEPTION", "leads"],
  ["ACCOUNTANT", "accounting"],
  ["SENIOR_ACCOUNTANT", "accounting"],
])("%s still starts on their own page", (role, destination) => {
  state.roleName = role;
  open(DashboardPage);
  expect(state.replaced).toEqual([`/org-a/${destination}`]);
  expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
});
