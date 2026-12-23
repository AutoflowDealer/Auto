import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import VehiclesPage from "@/app/(dashboard)/[orgId]/vehicles/page";
import { dictionaries } from "@/lib/i18n/dictionaries";

const NOW = Date.UTC(2026, 11, 22, 7);
const DAY = 86_400_000;
const OWNER = ["view:vehicles", "create:vehicles", "edit:vehicles", "delete:vehicles", "view:cost_price"];
const SALES = ["view:vehicles", "create:vehicles:request", "edit:vehicles:request"];

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  answers: {} as Record<string, unknown>,
  asked: [] as { name: string; args: Record<string, unknown> }[],
  sent: [] as { name: string; args: Record<string, unknown> }[],
  refuse: [] as unknown[],
  said: [] as string[],
  opened: {} as Record<string, Record<string, unknown>>,
  locale: "en" as "en" | "ar",
  paging: "Exhausted",
  loadMore: [] as number[],
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const read = (ref: never, args: Record<string, unknown> | "skip") => {
    if (args === "skip") return undefined;
    const name = getFunctionName(ref);
    state.asked.push({ name, args });
    const answer = state.answers[name];
    return typeof answer === "function" ? answer(args) : answer;
  };
  const orThrow = (result: unknown) => {
    if (result instanceof Error) throw result;
    return result;
  };
  return {
    useQuery: (ref: never, args: never) => orThrow(read(ref, args)),
    useQueries: (queries: Record<string, { query: never; args: never }>) =>
      Object.fromEntries(Object.entries(queries).map(([key, { query, args }]) => [key, read(query, args)])),
    usePaginatedQuery: (ref: never, args: never) => {
      const rows = orThrow(read(ref, args)) as unknown[] | undefined;
      return { results: rows ?? NONE, status: rows ? state.paging : "LoadingFirstPage", loadMore };
    },
    useMutation: (ref: never) => async (args: Record<string, unknown>) => {
      state.sent.push({ name: getFunctionName(ref), args });
      if (state.refuse.includes(args.vehicleId ?? args.requestId)) throw new Error("refused");
    },
    useConvex: () => ({ query: async () => null }),
  };
});
const NONE: unknown[] = [];
const loadMore = (count: number) => void state.loadMore.push(count);
vi.mock("next/navigation", () => ({
  usePathname: () => "/org1/vehicles",
  useSearchParams: () => params,
  useRouter: () => ({ push: () => {}, replace: () => {} }),
}));
const params = new URLSearchParams();
vi.mock("@/components/providers/OrgProvider", () => ({ useOrg: () => ({ activeOrgId: "org1" }) }));
vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({
    locale: state.locale,
    isRtl: state.locale === "ar",
    t: (key: keyof typeof dictionaries.en) => dictionaries[state.locale][key] ?? key,
  }),
}));
vi.mock("@/components/ui/sonner", () => ({
  toast: { success: (text: string) => state.said.push(text), error: (text: string) => state.said.push(text) },
}));
// The car's own dialogs have tests of their own. Here it matters what they are told.
vi.mock("@/components/vehicles/VehicleDialog", () => ({
  VehicleDialog: (told: Record<string, unknown>) => { state.opened.edit = told; return null; },
}));
vi.mock("@/components/vehicles/VehicleDetailsDialog", () => ({
  VehicleDetailsDialog: (told: Record<string, unknown>) => { state.opened.details = told; return null; },
}));
vi.mock("@/components/vehicles/VehicleImportDialog", () => ({
  VehicleImportDialog: (told: Record<string, unknown>) => { state.opened.import = told; return null; },
}));

const car = (id: string, days: number, more: object = {}) => ({
  _id: id, _creationTime: NOW - days * DAY, orgId: "org1", make: "Make", model: id, year: 2020, status: "AVAILABLE",
  sourceType: "STOCK", sellingPrice: 10_000, vin: `VIN-${id}`, imageUrls: ["photo"], purchasePrice: 7_123, ...more,
});
const facts = (vehicleId: string, days: number, more: object = {}) => ({
  vehicleId, stock: { since: NOW - days * DAY, basis: "ARRIVED", days }, lastPriceChange: null, waiting: [], ...more,
});
const counts = (more: object = {}) => ({
  inStock: 2, reserved: 0, longInStock: 1, longInStockDays: 60, waitingCars: 0, complete: true, waitingComplete: true, ...more,
});
const rows = (cars: object[], more: object = {}) => ({ cars, notRead: [], waitingComplete: true, ...more });
const askedFor = (name: string) => state.asked.filter((one) => one.name === name);
/** Stored names are kept apart from the text's direction by marks nobody sees. */
const text = () => document.body.textContent!.replace(/[\u2066-\u2069]/g, "");
const row = (id: string) => document.getElementById(`row-${id}`)!;
const press = (name: string | RegExp, inside: HTMLElement = document.body) => fireEvent.click(within(inside).getByRole("button", { name }));
const button = (name: string | RegExp) => screen.queryByRole("button", { name });
async function choose(id: string, action: string) {
  fireEvent.keyDown(within(row(id)).getByRole("button", { name: /^More for/ }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitem", { name: action }));
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.spyOn(console, "error").mockImplementation(() => {});
  Object.assign(state, {
    permissions: OWNER, asked: [], sent: [], refuse: [], said: [], opened: {}, locale: "en", paging: "Exhausted", loadMore: [],
    answers: {
      "memberships:getMyMembership": () => ({ userId: "me", permissions: state.permissions, isSystemOwnerRole: false }),
      "orgSettings:get": { timezone: "Asia/Amman", currency: "JOD" },
      "vehicles:list": [car("Young", 10), car("Old", 70)],
      "vehicleStock:counts": counts(),
      "vehicleStock:rows": rows([facts("Young", 10), facts("Old", 70)]),
      "vehicleRequests:listPending": [],
      "vehicleEdits:listPending": [],
      "vehicles:listAcquisitionBankOptions": [],
    },
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

test("the page opens on what is here and what is old, and the button opens the oldest car", () => {
  render(<VehiclesPage />);
  expect(screen.getByRole("heading", { name: "You have 2 cars. One has been here 60 days or more." })).toBeTruthy();
  expect(text().indexOf("Make Old")).toBeLessThan(text().indexOf("Make Young"));
  expect(within(row("Old")).getByText("Here for 70 days")).toBeTruthy();
  press(/Start with the oldest/);
  expect(state.opened.edit).toMatchObject({ vehicle: { _id: "Old" }, canEdit: true, canViewCost: true });
});

test("what the server could not read says so, and is never shown as nothing", () => {
  state.answers["vehicleStock:rows"] = rows([facts("Young", 10, { lastPriceChange: "UNKNOWN" })], { notRead: ["Old"] });
  render(<VehiclesPage />);
  expect(within(row("Young")).getByText("Could not check the last price")).toBeTruthy();
  expect(within(row("Old")).getByText("Could not check how long it has been here")).toBeTruthy();
  expect(screen.getByText("Could not check how long one car has been here.")).toBeTruthy();
  const before = askedFor("vehicleStock:rows").at(-1)!.args.refreshKey;
  press("Try again");
  expect(askedFor("vehicleStock:rows").at(-1)!.args.refreshKey).not.toBe(before);
});

test("a failed read of the days leaves the cars in place and says what is missing", () => {
  state.answers["vehicleStock:rows"] = new Error("down");
  render(<VehiclesPage />);
  expect(screen.getByText("Could not check how long 2 cars have been here.")).toBeTruthy();
  expect(within(row("Old")).getByText("Could not check how long it has been here")).toBeTruthy();
});

test("a count that is not complete says at least, and draws no lanes", () => {
  state.answers["vehicleStock:counts"] = counts({ inStock: 900, longInStock: 3, complete: false });
  render(<VehiclesPage />);
  expect(screen.getByRole("heading", { name: "You have at least 900 cars. At least three have been here 60 days or more." })).toBeTruthy();
  expect(screen.getByText("You have a lot of cars, so these numbers are not complete.")).toBeTruthy();
  expect(text()).not.toContain("Price of");
});

test("a failed count and a failed list each say so, without a number", () => {
  state.answers["vehicleStock:counts"] = new Error("down");
  const view = render(<VehiclesPage />);
  expect(screen.getByRole("heading", { name: "Could not check how many cars you have" })).toBeTruthy();
  expect(row("Old")).toBeTruthy();
  view.unmount();
  state.answers["vehicles:list"] = new Error("down");
  render(<VehiclesPage />);
  expect(within(screen.getByRole("alert")).getByText("Could not load the cars.")).toBeTruthy();
  expect(screen.queryByText("No vehicles found.")).toBeNull();
});

test("nothing old and nothing waiting is said calmly, and adding a car is the main thing", () => {
  state.answers["vehicleStock:counts"] = counts({ longInStock: 0 });
  render(<VehiclesPage />);
  expect(screen.getByText("Nothing is needed here now")).toBeTruthy();
  expect(button(/Start with the oldest/)).toBeNull();
});

test("an empty lot offers the ways to add a car that this person has", () => {
  Object.assign(state.answers, { "vehicles:list": [], "vehicleStock:counts": counts({ inStock: 0, longInStock: 0 }), "vehicleStock:rows": rows([]) });
  const view = render(<VehiclesPage />);
  expect(screen.getByRole("heading", { name: "The lot is empty" })).toBeTruthy();
  expect(button("From an Excel file")).toBeTruthy();
  view.unmount();
  state.permissions = ["view:vehicles", "create:vehicles", "edit:vehicles"];
  const noCost = render(<VehiclesPage />);
  // An import compares costs, so it needs the right to see them.
  expect(button("Add a car")).toBeTruthy();
  expect(button("From an Excel file")).toBeNull();
  noCost.unmount();
  state.permissions = ["view:vehicles"];
  render(<VehiclesPage />);
  expect(button("Add a car")).toBeNull();
});

test("someone who may not see costs meets none, in the list, the requests, the order or the dialogs", () => {
  state.permissions = OWNER.filter((one) => one !== "view:cost_price");
  // The server leaves the cost out for them. Were it ever sent, the page would still not show it.
  state.answers["vehicleEdits:listPending"] = [
    { _id: "e1", _creationTime: NOW, type: "UPDATE", payload: { purchasePrice: 6_500, color: "Blue" }, user: { name: "Samer" }, vehicle: car("Old", 70) },
  ];
  state.answers["vehicles:list"] = [car("Young", 10, { purchasePrice: undefined }), car("Old", 70)];
  render(<VehiclesPage />);
  press("More");
  expect(text()).toContain("Would change: colour");
  expect(text()).not.toMatch(/cost|profit|commission|7,123|6,500/i);
  for (const option of screen.getAllByRole("option")) expect(option.textContent).not.toMatch(/cost|profit|commission/i);
  press(/^Make Old/, row("Old"));
  expect(state.opened.details).toMatchObject({ canViewPurchasePrice: false });
});

test("a missing cost is pointed out to someone who may see costs", () => {
  state.answers["vehicles:list"] = [car("Young", 10, { purchasePrice: undefined }), car("Old", 70)];
  render(<VehiclesPage />);
  expect(within(row("Young")).getByText("Missing: what it cost")).toBeTruthy();
});

test("a consigned car shows its price and never a profit", () => {
  state.answers["vehicles:list"] = [car("Young", 10), car("Old", 70, { sourceType: "SOURCED", sourceCost: 6_000, arrivedAt: NOW - 70 * DAY })];
  render(<VehiclesPage />);
  expect(row("Old").textContent).toContain("10,000");
  expect(text()).not.toMatch(/profit|4,000|6,000/i);
});

test("a salesperson asks for a new status, and cannot archive or see the manager's requests", async () => {
  state.permissions = SALES;
  render(<VehiclesPage />);
  expect(askedFor("vehicleRequests:listPending")).toEqual([]);
  expect(askedFor("vehicleEdits:listPending")).toEqual([]);
  expect(button("Ask to add a car")).toBeTruthy();
  await choose("Old", "Ask to change the status");
  expect(screen.queryByRole("menuitem", { name: "Move to the archive" })).toBeNull();
  const status = screen.getByLabelText("The new status");
  // Putting a car back on order is the manager's alone.
  expect(within(status).queryByRole("option", { name: "On order" })).toBeNull();
  fireEvent.change(status, { target: { value: "RESERVED" } });
  fireEvent.change(screen.getByLabelText(/^Why/), { target: { value: "deposit paid" } });
  press("Send the request");
  await waitFor(() => expect(state.sent).toEqual([
    { name: "vehicleRequests:create", args: { orgId: "org1", vehicleId: "Old", requestedStatus: "RESERVED", notes: "deposit paid" } },
  ]));
});

test("a viewer changes nothing", async () => {
  state.permissions = ["view:vehicles"];
  render(<VehiclesPage />);
  expect(button(/dd a car/)).toBeNull();
  fireEvent.keyDown(within(row("Old")).getByRole("button", { name: /^More for/ }), { key: "Enter" });
  expect((await screen.findAllByRole("menuitem")).map((one) => one.textContent)).toEqual(["Photos", "What changed on it"]);
});

test("several cars change together, and only the refused ones stay chosen", async () => {
  state.refuse = ["Old"];
  render(<VehiclesPage />);
  press("More");
  press("Choose several");
  press("Choose all shown");
  press("Change the status");
  fireEvent.change(screen.getByLabelText("The new status"), { target: { value: "IN_REPAIR" } });
  press("Save the status");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(state.sent.map(({ name, args }) => [name, args.vehicleId, args.status])).toEqual([
    ["vehicles:update", "Old", "IN_REPAIR"],
    ["vehicles:update", "Young", "IN_REPAIR"],
  ]);
  expect((within(row("Old")).getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
  expect((within(row("Young")).getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
});

test("archiving asks first", async () => {
  render(<VehiclesPage />);
  await choose("Old", "Move to the archive");
  expect(state.sent).toEqual([]);
  press("Move to the archive", screen.getByRole("dialog"));
  await waitFor(() => expect(state.sent).toEqual([{ name: "vehicles:softDelete", args: { orgId: "org1", vehicleId: "Old" } }]));
});

test("requests come first, and a new car needs its owner named before it is approved", async () => {
  state.answers["vehicleRequests:listPending"] = [
    { _id: "r1", _creationTime: NOW - DAY, requestedStatus: "RESERVED", user: { name: "Lina" }, vehicle: { make: "Make", model: "Old", year: 2020, currentStatus: "AVAILABLE" } },
  ];
  state.answers["vehicleEdits:listPending"] = [
    { _id: "e1", _creationTime: NOW, type: "CREATE", payload: { make: "Kia", model: "Cerato", year: 2021 }, user: { name: "Samer" }, vehicle: null },
  ];
  render(<VehiclesPage />);
  expect(screen.getByRole("heading", { name: "2 requests about your cars are waiting for you" })).toBeTruthy();
  expect(button(/Start with the oldest/)).toBeNull();
  expect(askedFor("vehicles:listAcquisitionBankOptions")).toEqual([]);
  press("Review the requests");
  expect(askedFor("vehicles:listAcquisitionBankOptions")[0]?.args).toEqual({ orgId: "org1", purpose: "EDIT" });
  const dialog = screen.getByRole("dialog");
  expect((within(dialog).getByRole("button", { name: /^Approve: .*Cerato/ }) as HTMLButtonElement).disabled).toBe(true);
  press(/^Reject: .*Cerato/, dialog);
  await waitFor(() => expect(state.sent).toEqual([{ name: "vehicleEdits:resolve", args: { orgId: "org1", requestId: "e1", status: "REJECTED" } }]));
  await waitFor(() => expect((within(dialog).getByRole("button", { name: /^Approve: .*Old/ }) as HTMLButtonElement).disabled).toBe(false));
  press(/^Approve: .*Old/, dialog);
  await waitFor(() => expect(state.sent[1]).toEqual({ name: "vehicleRequests:resolve", args: { orgId: "org1", requestId: "r1", status: "APPROVED" } }));
});

test("requests that could not be read are not called none", () => {
  state.answers["vehicleEdits:listPending"] = new Error("down");
  render(<VehiclesPage />);
  expect(within(screen.getByRole("alert")).getByText("Could not check if any request is waiting for you.")).toBeTruthy();
  expect(screen.queryByText("Nothing is needed here now")).toBeNull();
});

test("cars wait until the older pages are in, and stop once every car here is", () => {
  state.paging = "CanLoadMore";
  state.answers["vehicles:list"] = [car("Young", 10)];
  const view = render(<VehiclesPage />);
  expect(state.loadMore).toEqual([100]);
  expect(row("Young")).toBeNull();
  state.answers["vehicles:list"] = [car("Young", 10), car("Old", 70)];
  view.rerender(<VehiclesPage />);
  expect(row("Young")).toBeTruthy();
  expect(state.loadMore).toEqual([100]);
  press("Show more");
  expect(state.loadMore).toEqual([100, 100]);
});

test("the same page speaks Arabic", () => {
  state.locale = "ar";
  render(<VehiclesPage />);
  expect(screen.getByRole("heading", { name: "عندك سيارتين. وحدة منها صار لها 60 يوم أو أكثر." })).toBeTruthy();
  expect(within(row("Old")).getByText("عنا من 70 يوم")).toBeTruthy();
});
