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
  formsMounted: 0,
  locale: "en" as "en" | "ar",
  paging: "Exhausted",
  loadMore: [] as number[],
  /** What every change waits for before it is answered. */
  slow: undefined as Promise<void> | undefined,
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
      await state.slow;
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
let params = new URLSearchParams();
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
vi.mock("@/components/vehicles/VehicleDialog", async () => {
  const { useEffect } = await import("react");
  return {
    VehicleDialog: (told: Record<string, unknown>) => {
      useEffect(() => void (state.formsMounted += 1), []);
      state.opened.edit = told;
      return null;
    },
  };
});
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
  params = new URLSearchParams();
  Object.assign(state, {
    slow: undefined, permissions: OWNER, asked: [], sent: [], refuse: [], said: [], opened: {}, locale: "en", paging: "Exhausted", loadMore: [],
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
  vi.unstubAllGlobals();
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
});

test("a car's name leads to its own page", () => {
  render(<VehiclesPage />);
  expect(within(row("Old")).getByRole("link", { name: /^Make Old/ }).getAttribute("href")).toBe("/org1/vehicles/Old");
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


test("approving a car in the lot acknowledges the displayed dealership fields", async () => {
  state.answers["vehicleEdits:listPending"] = [{
    _id: "e1", _creationTime: NOW, type: "CREATE",
    payload: { make: "Kia", model: "Cerato", year: 2021, sourceType: "STOCK" },
    intake: [{ code: 12, name: "Sunroof", value: "Yes", existing: false }],
    user: { name: "Samer" }, vehicle: null,
  }];
  render(<VehiclesPage />);
  press("Review the requests");
  const dialog = screen.getByRole("dialog");
  expect(within(dialog).getByText("Sunroof")).toBeTruthy();
  press(/^Approve: .*Cerato/, dialog);
  await waitFor(() => expect(state.sent).toContainEqual({
    name: "vehicleEdits:resolve",
    args: { orgId: "org1", requestId: "e1", status: "APPROVED", reviewedIntake: true },
  }));
});

test("the way here from the page of one car opens the requests at once, only for someone who may answer them", () => {
  state.answers["vehicleRequests:listPending"] = [
    { _id: "r1", _creationTime: NOW - DAY, requestedStatus: "IN_REPAIR", user: { name: "Lina" }, vehicle: { make: "Make", model: "Old", year: 2020, currentStatus: "AVAILABLE" } },
  ];
  params = new URLSearchParams("approvals=true");
  const view = render(<VehiclesPage />);
  expect(within(screen.getByRole("dialog")).getByRole("button", { name: /^Approve: .*Old/ })).toBeTruthy();
  view.unmount();
  state.permissions = ["view:vehicles", "edit:vehicles:request"];
  render(<VehiclesPage />);
  expect(screen.queryByRole("dialog")).toBeNull();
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

test("no amount is shown in a guessed currency, and a chosen car's file names the dealership's own", () => {
  state.answers["orgSettings:get"] = undefined;
  const view = render(<VehiclesPage />);
  expect(text()).not.toMatch(/JOD|10,000/);
  // Null is an answer: this person may not read the settings, and the server's default applies.
  state.answers["orgSettings:get"] = null;
  view.rerender(<VehiclesPage />);
  expect(row("Old").textContent).toContain("JOD");
  state.answers["orgSettings:get"] = { timezone: "Asia/Amman", currency: "USD" };
  view.rerender(<VehiclesPage />);
  expect(row("Old").textContent).toContain("USD");
  press("More");
  press("Choose several");
  press("Choose all shown");
  let file = "";
  vi.stubGlobal("Blob", class { constructor(parts: string[]) { file = parts.join(""); } });
  vi.stubGlobal("URL", Object.assign(URL, { createObjectURL: () => "blob:cars", revokeObjectURL: () => {} }));
  press("Download as a file");
  expect(file).toContain('"Price (USD)"');
  expect(file).not.toContain("JOD");
});

test("cars cannot be chosen before they are shown", () => {
  state.paging = "CanLoadMore";
  state.answers["vehicles:list"] = [car("Young", 10)];
  const view = render(<VehiclesPage />);
  press("More");
  press("Choose several");
  expect(row("Young")).toBeNull();
  expect((button("Choose all shown") as HTMLButtonElement).disabled).toBe(true);
  state.answers["vehicles:list"] = [car("Young", 10), car("Old", 70)];
  view.rerender(<VehiclesPage />);
  expect((button("Choose all shown") as HTMLButtonElement).disabled).toBe(false);
});

test("a result that may miss a car says so far, and one that cannot is exact", () => {
  state.paging = "CanLoadMore";
  render(<VehiclesPage />);
  // Every car here is loaded, but one on order may be further back.
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Tucson" } });
  expect(screen.getByText("No car matches so far")).toBeTruthy();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
  press(/^For sale/);
  expect(screen.getByText("2 cars", { selector: "[role=status]" })).toBeTruthy();
});

test("the old cars are not counted exactly while one car's age is unknown", () => {
  state.answers["vehicleStock:rows"] = rows([facts("Old", 70)], { notRead: ["Young"] });
  render(<VehiclesPage />);
  press(/^60 days and more/);
  expect(screen.getByText("1 car so far")).toBeTruthy();
});

test("a count of waiting requests that is not complete says at least", () => {
  state.permissions = SALES;
  state.answers["vehicleStock:counts"] = counts({ waitingCars: 3, waitingComplete: false });
  const view = render(<VehiclesPage />);
  expect(screen.getByText("At least 3 cars have a request waiting for the manager.")).toBeTruthy();
  state.answers["vehicleStock:counts"] = counts({ waitingCars: 3 });
  view.rerender(<VehiclesPage />);
  expect(screen.getByText("3 cars have a request waiting for the manager.")).toBeTruthy();
});

test("yesterday's numbers are not shown as today's while today's are on their way", async () => {
  state.answers["vehicleStock:rows"] = rows([facts("Old", 70)], { notRead: ["Young"] });
  render(<VehiclesPage />);
  state.answers["vehicleStock:counts"] = undefined;
  state.answers["vehicleStock:rows"] = undefined;
  // Another try on the same day keeps what is known.
  press("Try again");
  expect(text()).toContain("You have 2 cars");
  expect(text()).toContain("Here for 70 days");
  vi.setSystemTime(NOW + DAY);
  fireEvent(document, new Event("visibilitychange"));
  expect(text()).not.toContain("You have 2 cars");
  expect(text()).not.toContain("Here for 70 days");
});

const colourAndPrice = {
  _id: "e1", _creationTime: NOW, type: "UPDATE", user: { name: "Samer" }, vehicle: car("Old", 70),
  payload: { sellingPrice: 9_000, color: "Blue", purchasePrice: 6_500 },
};

test("website condition is explicit in a waiting change", () => {
  state.answers["vehicleEdits:listPending"] = [{ ...colourAndPrice, payload: { websiteCondition: "used" } }];
  render(<VehiclesPage />);
  press("Review the requests");
  expect(screen.getByRole("dialog").textContent).toContain("website condition from Unspecified to Used");
});

test("requests that stop being readable while they are being answered are not called answered", () => {
  state.answers["vehicleEdits:listPending"] = [colourAndPrice];
  const view = render(<VehiclesPage />);
  press("Review the requests");
  state.answers["vehicleEdits:listPending"] = new Error("down");
  view.rerender(<VehiclesPage />);
  const dialog = within(screen.getByRole("dialog"));
  expect(dialog.getByText("Could not check if any request is waiting for you.")).toBeTruthy();
  expect(dialog.queryByText("No request is waiting any more.")).toBeNull();
  state.answers["vehicleEdits:listPending"] = undefined;
  view.rerender(<VehiclesPage />);
  expect(dialog.queryByText("No request is waiting any more.")).toBeNull();
  state.answers["vehicleEdits:listPending"] = [];
  view.rerender(<VehiclesPage />);
  expect(dialog.getByText("No request is waiting any more.")).toBeTruthy();
});

test("an answer on its way still holds the buttons after the dialog was closed and opened again", async () => {
  let arrive = () => {};
  state.slow = new Promise<void>((resolve) => { arrive = resolve; });
  state.answers["vehicleEdits:listPending"] = [colourAndPrice];
  render(<VehiclesPage />);
  press("Review the requests");
  press(/^Approve:/);
  press("Close", screen.getByRole("dialog"));
  expect(screen.queryByRole("dialog")).toBeNull();
  press("Review the requests");
  expect((button(/^Approve:/) as HTMLButtonElement).disabled).toBe(true);
  expect((button(/^Reject:/) as HTMLButtonElement).disabled).toBe(true);
  arrive();
  await waitFor(() => expect((button(/^Reject:/) as HTMLButtonElement).disabled).toBe(false));
  expect(state.sent).toHaveLength(1);
});

test("a request for a new price also says what else it would change", () => {
  state.answers["vehicleEdits:listPending"] = [colourAndPrice];
  const view = render(<VehiclesPage />);
  expect(text()).toContain("The price now is");
  expect(text()).toContain("Would also change: colour, what it cost");
  view.unmount();
  state.permissions = OWNER.filter((one) => one !== "view:cost_price");
  render(<VehiclesPage />);
  expect(screen.getByText("Would also change: colour")).toBeTruthy();
});

test("a car's open form stays as it is while the list fails and is asked for again", () => {
  const view = render(<VehiclesPage />);
  press(/Start with the oldest/);
  const mounted = state.formsMounted;
  const cars = state.answers["vehicles:list"];
  state.answers["vehicles:list"] = new Error("down");
  view.rerender(<VehiclesPage />);
  expect(screen.getByText("Could not load the cars.")).toBeTruthy();
  expect(state.opened.edit).toMatchObject({ open: true, vehicle: { _id: "Old" } });
  state.answers["vehicles:list"] = cars;
  press("Try again");
  expect(state.opened.edit).toMatchObject({ open: true, vehicle: { _id: "Old" } });
  expect(state.formsMounted).toBe(mounted);
});

test("a search survives a list that failed and was asked for again", () => {
  const view = render(<VehiclesPage />);
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Old" } });
  const cars = state.answers["vehicles:list"];
  state.answers["vehicles:list"] = new Error("down");
  view.rerender(<VehiclesPage />);
  expect(screen.queryByRole("searchbox")).toBeNull();
  state.answers["vehicles:list"] = cars;
  press("Try again");
  expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("Old");
  expect(row("Young")).toBeNull();
});

test("the dashboard age link uses stock days and keeps unknown ages out of exact counts", () => {
  params = new URLSearchParams("status=AVAILABLE&sort=oldest&minAge=39");
  state.answers["vehicles:list"] = [car("Young", 75), car("Old", 38)];
  state.answers["vehicleStock:rows"] = undefined;
  const view = render(<VehiclesPage />);
  expect(screen.getByText("Loading inventory...", { selector: "[role=status]" })).toBeTruthy();
  expect(screen.queryByText(/^No car matches/)).toBeNull();
  state.answers["vehicleStock:rows"] = rows([facts("Young", 3), facts("Old", 39)]);
  view.rerender(<VehiclesPage />);
  expect(row("Young")).toBeNull();
  expect(row("Old")).toBeTruthy();
  state.locale = "ar";
  view.rerender(<VehiclesPage />);
  expect(text()).toContain("بالمعرض من 39 يوم أو أكثر");
  state.locale = "en";
  state.answers["vehicleStock:rows"] = rows([facts("Old", 39)], { notRead: ["Young"] });
  view.rerender(<VehiclesPage />);
  expect(screen.getByText("1 car so far")).toBeTruthy();
});

test("a link followed on the open page is obeyed, and one that asks for every car shows the sold ones too", () => {
  state.answers["vehicles:list"] = [car("Young", 10), car("Old", 70, { status: "RESERVED" }), car("Gone", 90, { status: "SOLD" })];
  state.answers["vehicleStock:counts"] = counts({ reserved: 1 });
  const view = render(<VehiclesPage />);
  const shown = () => ["Young", "Old", "Gone"].filter((id) => row(id));
  expect(shown()).toEqual(["Young", "Old"]);
  params = new URLSearchParams("status=RESERVED");
  view.rerender(<VehiclesPage />);
  expect(shown()).toEqual(["Old"]);
  params = new URLSearchParams("status=AVAILABLE&minAge=5");
  view.rerender(<VehiclesPage />);
  expect(shown()).toEqual(["Young"]);
  params = new URLSearchParams("status=ALL");
  view.rerender(<VehiclesPage />);
  expect(shown()).toEqual(["Young", "Old", "Gone"]);
  params = new URLSearchParams();
  view.rerender(<VehiclesPage />);
  expect(shown()).toEqual(["Young", "Old"]);
});

test("an empty dealership still has its export and its saved choices", () => {
  Object.assign(state.answers, { "vehicles:list": [], "vehicleStock:counts": counts({ inStock: 0, longInStock: 0 }), "vehicleStock:rows": rows([]) });
  render(<VehiclesPage />);
  press("More");
  expect(button("Export")).toBeTruthy();
  expect(button("Save this choice")).toBeTruthy();
  expect(screen.queryByRole("searchbox")).toBeNull();
});

test("the same page speaks Arabic", () => {
  state.locale = "ar";
  render(<VehiclesPage />);
  expect(screen.getByRole("heading", { name: "عندك سيارتين. وحدة منها صار لها 60 يوم أو أكثر." })).toBeTruthy();
  expect(within(row("Old")).getByText("عنا من 70 يوم")).toBeTruthy();
});
