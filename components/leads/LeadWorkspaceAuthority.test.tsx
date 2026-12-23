/** One lead's page, with the real page, words and permissions. Only Convex, the address and the toasts are replaced. */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import LeadWorkspacePage from "@/app/(dashboard)/[orgId]/leads/[leadId]/page";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { LanguageProvider } from "@/components/providers/LanguageProvider";

const DAY = 24 * 60 * 60 * 1000;
const EVERYTHING = [
  "view:org", "view:leads", "edit:leads", "delete:leads", "view:users", "view:customers", "view:vehicles", "view:tasks", "create:tasks", "view:sales", "create:sales",
];
const state = vi.hoisted(() => ({
  permissions: [] as string[],
  answers: {} as Record<string, unknown>,
  asked: [] as string[],
  sent: [] as { name: string; args: unknown }[],
  said: [] as string[],
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const guards: Record<string, string> = { "customers:getRelations": "view:customers", "memberships:list": "view:users", "customers:selectorOptions": "view:customers", "vehicles:selectorOptions": "view:vehicles" };
  function read(ref: never, args: unknown): unknown {
    if (args === "skip") return undefined;
    const name = getFunctionName(ref);
    state.asked.push(name);
    if (guards[name] && !state.permissions.includes(guards[name])) return new Error("Refused: " + name);
    if (Object.hasOwn(state.answers, name)) return state.answers[name];
    switch (name) {
      case "organizations:listMine": return [{ _id: "org1", name: "Synthetic Dealer" }];
      case "memberships:getMyMembership": return { userId: "me", roleName: "Synthetic", permissions: state.permissions };
      case "memberships:list": return [{ userId: "me", userName: "Rami" }, { userId: "lina", userName: "Lina" }];
      case "orgSettings:get": return { timezone: "Asia/Amman" };
      case "customers:getRelations": return { tasks: [], quotes: [] };
      case "leadActivities:listForLead": case "orgPipelineStages:list": case "orgCustomFields:list": case "socialInbox:listEventsForCustomer":
      case "customers:selectorOptions": case "vehicles:selectorOptions": return [];
      default: return null;
    }
  }
  const query = (ref: never, args: unknown) => {
    const answer = read(ref, args);
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const write = (ref: never) => async (args: unknown) => void state.sent.push({ name: getFunctionName(ref), args });
  return {
    useConvexAuth: () => ({ isAuthenticated: true }),
    useQuery: query,
    useQueries: (asked: Record<string, { query: never; args: unknown }>) =>
      Object.fromEntries(Object.entries(asked).map(([key, one]) => [key, read(one.query, one.args)])),
    usePaginatedQuery: (ref: never, args: unknown) => ({ results: query(ref, args) ?? [], status: "Exhausted", loadMore: () => {} }),
    useMutation: write,
    useAction: write,
  };
});
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org1", leadId: "l1" }), usePathname: () => "/org1/leads/l1",
  useSearchParams: () => new URLSearchParams(), useRouter: () => ({ replace: () => {}, push: () => {} }),
}));
vi.mock("@/components/ui/sonner", () => {
  const say = (text: string) => state.said.push(text);
  return { toast: { success: say, error: say, warning: say } };
});

const car = { _id: "v1", year: 2021, make: "Kia", model: "K5", status: "AVAILABLE", sellingPrice: 17900, vin: "SAMPLE" };
const theLead = (more: Record<string, unknown> = {}) => ({
  _id: "l1", _creationTime: Date.now() - 3 * DAY, updatedAt: Date.now() - DAY, orgId: "org1", customerId: "c1", vehicleId: "v1", assignedUserId: "lina",
  stage: "CONTACTED", source: "Instagram DM", customer: { _id: "c1", firstName: "Dana", lastName: "Omar", phone: "+962 7 0000 0014" }, vehicle: car,
  assignedUser: { _id: "lina", name: "Lina" }, ...more,
});
const written = (id: string, days: number, waiting: boolean) => ({
  id, waiting, platform: "instagram", kind: "dm", text: "Text " + id, createdAt: Date.now() - days * DAY - 1000, autoRepliedAt: null, manualRepliedAt: waiting ? null : 1,
});
const step = (action: string, more = {}) => ({ _id: action + JSON.stringify(more), action, createdAt: Date.now(), actorName: "Lina", isSystemActor: false, ...more });
const nothingWritten = { total: 0, waitingCount: 0, unansweredCount: 0, messages: [] };

beforeEach(() => {
  Object.assign(state, { permissions: EVERYTHING, asked: [], sent: [], said: [] });
  state.answers = { "leads:get": theLead(), "leads:customerMessages": nothingWritten };
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: () => {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const page = () => <OrgProvider><LanguageProvider><LeadWorkspacePage /></LanguageProvider></OrgProvider>;
const now = () => document.querySelector<HTMLElement>("section[aria-labelledby=lead-now]")!;
const dialog = () => within(screen.getByRole("dialog"));
const press = (name: string, where: Pick<typeof screen, "getByRole"> = screen) => fireEvent.click(where.getByRole("button", { name }));
function openRow(title: string) {
  const row = screen.getByText(title, { selector: "summary span" }).closest("details")!;
  row.open = true;
  fireEvent(row, new Event("toggle"));
  return within(row);
}

test("someone who waits comes first: whose turn, since when, what they wrote and the way to answer", () => {
  state.answers["leads:customerMessages"] = { total: 3, waitingCount: 2, unansweredCount: 9, messages: [written("b", 1, true), written("a", 2, true), written("old", 9, false)] };
  render(page());
  expect(now().querySelector("h2")?.textContent).toBe("Reply. They have waited 2 days.");
  expect(now().textContent).toContain("Text b");
  expect(within(now()).getAllByRole("button")[0].textContent).toBe("Open the chat and reply");
  // Older ones that wait too were not sent, so the time is a floor.
  cleanup();
  state.answers["leads:customerMessages"] = { total: 40, waitingCount: 30, unansweredCount: 30, messages: [written("b", 1, true)] };
  render(page());
  expect(now().querySelector("h2")?.textContent).toBe("Reply. They have waited at least 1 day.");
});

test("messages that could not be read are never taken for nobody waiting", () => {
  state.answers["leads:customerMessages"] = new Error("no messages");
  render(page());
  expect(now().textContent).toContain("we do not know whether they are waiting");
  expect(now().textContent).not.toContain("Nothing is needed now");
  cleanup();
  // Something else comes first, and what was not checked is said beside it.
  state.answers["leads:get"] = theLead({ stage: "NEW" });
  render(page());
  expect(now().textContent).toContain("Make the first call.");
  expect(now().textContent).toContain("They may be waiting for a reply.");
});

test("a reader sees the lead and no way to change it, and asks for nothing guarded", () => {
  state.permissions = ["view:org", "view:leads"];
  render(page());
  expect(screen.getByRole("heading", { level: 1, name: "Dana Omar" })).toBeTruthy();
  for (const title of ["How far along", "Appointments and tasks", "Quotes", "Team notes", "Contact details", "History"]) openRow(title);
  for (const name of ["Edit", "Change it", "Change the stage", "Will not buy", "Write a note", "Give to someone else", "Remove from the list", "Set a time", "New task"])
    expect(screen.queryByRole("button", { name })).toBeNull();
  for (const name of ["Start a sale", "Open the customer", "Open the car"]) expect(screen.queryByRole("link", { name })).toBeNull();
  for (const guarded of ["customers:getRelations", "memberships:list", "leads:getLinkedSale"]) expect(state.asked).not.toContain(guarded);
});

test("losing the permission takes the open form away", () => {
  const view = render(page());
  press("Edit");
  expect(screen.getByRole("dialog")).toBeTruthy();
  state.permissions = ["view:org", "view:leads"];
  view.rerender(<OrgProvider><LanguageProvider><LeadWorkspacePage /></LanguageProvider></OrgProvider>);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test.each([
  [["view:sales"], false],
  [["create:sales"], false],
  [["view:sales", "create:sales"], true],
  [["view:sales", "create:sales:request"], true],
])("with %j a sale can be started: %s", (more, may) => {
  state.permissions = ["view:org", "view:leads", ...more];
  render(page());
  const link = screen.queryByRole("link", { name: "Start a sale" });
  expect(link?.getAttribute("href") ?? null).toBe(may ? "/org1/sales?leadId=l1&customerId=c1&vehicleId=v1" : null);
});

test("without a car there is no sale to start, and the car is what is asked for", async () => {
  state.answers["leads:get"] = theLead({ vehicleId: undefined, vehicle: null });
  state.answers["vehicles:selectorOptions"] = [{ ...car, status: "AVAILABLE" }];
  render(page());
  expect(now().textContent).toContain("No car is chosen");
  expect(screen.queryByRole("link", { name: "Start a sale" })).toBeNull();
});

test("each change sends only what it is about", async () => {
  render(page());
  openRow("How far along");
  press("Change the stage");
  fireEvent.click(dialog().getByRole("radio", { name: "Agreeing a price" }));
  press("Save", dialog());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  press("Will not buy");
  fireEvent.click(dialog().getByRole("radio", { name: "Bought from someone else" }));
  press("Record", dialog());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  openRow("Team notes");
  press("Write a note");
  fireEvent.change(dialog().getByRole("textbox"), { target: { value: "  Called  " } });
  press("Save", dialog());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  openRow("History");
  press("Remove from the list");
  press("Remove", dialog());
  await waitFor(() => expect(state.sent).toHaveLength(4));
  const lead = { orgId: "org1", leadId: "l1" };
  expect(state.sent).toEqual([
    { name: "leads:update", args: { ...lead, stage: "NEGOTIATION" } },
    { name: "leadLifecycle:markLost", args: { ...lead, reason: "BOUGHT_ELSEWHERE" } },
    { name: "leads:addNote", args: { ...lead, note: "Called" } },
    { name: "leads:softDelete", args: lead },
  ]);
});

test("a first call is recorded as a note, moves a new lead on, and can leave a task", async () => {
  state.answers["leads:get"] = theLead({ stage: "NEW" });
  render(page());
  press("Record what happened");
  fireEvent.click(dialog().getByRole("radio", { name: "We spoke" }));
  fireEvent.click(dialog().getByRole("radio", { name: "Tomorrow" }));
  press("Record", dialog());
  await waitFor(() => expect(state.sent).toHaveLength(3));
  expect(state.sent.slice(0, 2)).toEqual([
    { name: "leads:addNote", args: { orgId: "org1", leadId: "l1", note: "We spoke" } },
    { name: "leads:update", args: { orgId: "org1", leadId: "l1", stage: "CONTACTED" } },
  ]);
  expect(state.sent[2]).toMatchObject({ name: "tasks:create", args: { leadId: "l1", customerId: "c1", vehicleId: "v1", assignedTo: "lina", title: "Call Dana Omar", status: "PENDING" } });
});

test("a lead that did not buy says why, and following up again names nobody new", async () => {
  state.answers["leads:get"] = theLead({ stage: "LOST", lostReason: "CHANGED_MIND", lostAt: Date.now() });
  render(page());
  expect(now().querySelector("h2")?.textContent).toBe("Changed their mind");
  openRow("Contact details");
  expect(screen.queryByRole("button", { name: "Give to someone else" })).toBeNull();
  press("Follow up again");
  press("Follow up again", dialog());
  await waitFor(() => expect(state.sent).toEqual([{ name: "leadLifecycle:bringBack", args: { orgId: "org1", leadId: "l1", action: "reopen", assignedUserId: undefined } }]));
});

test("a lead that bought leads to its deal", () => {
  state.answers["leads:get"] = theLead({ stage: "WON" });
  state.answers["leads:getLinkedSale"] = { _id: "s1" };
  render(page());
  expect(screen.getByRole("link", { name: "Open the deal" }).getAttribute("href")).toBe("/org1/sales/s1/deal");
  expect(screen.queryByRole("link", { name: "Start a sale" })).toBeNull();
});

test("a removed lead says who removed it and comes back on the list, and a lost one still lost", async () => {
  state.answers["leads:get"] = new Error("Lead not found in this organization.");
  state.answers["leadActivities:listForLead"] = [step("DELETED", { field: "stage", fromValue: "LOST" })];
  render(page());
  expect(screen.getByRole("heading", { level: 1, name: "This lead was removed" })).toBeTruthy();
  expect(screen.getByText(/recorded as “did not buy” before that, and stay so/)).toBeTruthy();
  press("Put back on the list");
  await waitFor(() => expect(state.said).toEqual(["Back, and still recorded as “did not buy”"]));
  expect(state.sent).toEqual([{ name: "leadLifecycle:bringBack", args: { orgId: "org1", leadId: "l1", action: "restore" } }]);
  cleanup();
  // Putting back takes the permission to remove as well as the one to change a lead.
  for (const missing of ["delete:leads", "edit:leads"]) {
    state.permissions = EVERYTHING.filter((one) => one !== missing);
    render(page());
    expect(screen.getByRole("heading", { level: 1, name: "This lead was removed" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Put back on the list" })).toBeNull();
    cleanup();
  }
});

test("following up again offers no way to take the salesperson off, because the server keeps them", () => {
  const sellers = () => within(dialog().getByLabelText("Salesperson")).getAllByRole("option").map(({ textContent }) => textContent);
  state.answers["leads:get"] = theLead({ stage: "LOST", lostReason: "CHANGED_MIND" });
  render(page());
  press("Follow up again");
  expect(sellers()).toEqual(["Lina", "Rami"]);
  cleanup();
  state.answers["leads:get"] = theLead({ stage: "LOST", lostReason: "CHANGED_MIND", assignedUserId: undefined, assignedUser: null });
  render(page());
  press("Follow up again");
  expect(sellers()).toEqual(["No salesperson", "Rami", "Lina"]);
});

test("a failed read is not a lead that does not exist", () => {
  state.answers["leads:get"] = new Error("Lead not found in this organization.");
  state.answers["leadActivities:listForLead"] = new Error("Lead not found in this organization.");
  render(page());
  expect(screen.getByText("This lead is not at this dealership.")).toBeTruthy();
  cleanup();
  state.answers["leads:get"] = new Error("The server is not answering");
  render(page());
  expect(screen.getByRole("alert").textContent).toContain("The leads could not be loaded.");
  expect(screen.queryByText("This lead is not at this dealership.")).toBeNull();
});

test("trying again lets go of the read that failed, and only that one, then asks for it anew", async () => {
  state.answers["leads:customerMessages"] = new Error("no messages");
  render(page());
  state.asked = [];
  press("Try again", within(now()));
  expect(state.asked).toContain("leads:get");
  expect(state.asked).not.toContain("leads:customerMessages");
  state.answers["leads:customerMessages"] = nothingWritten;
  await waitFor(() => expect(state.asked).toContain("leads:customerMessages"));
  expect(now().textContent).not.toContain("we do not know whether they are waiting");
});

test("the history says stages, sources and reasons in words", () => {
  state.answers["leadActivities:listForLead"] = [
    step("UPDATED", { field: "lostReason", fromValue: "PRICE_TOO_HIGH", toValue: "CHANGED_MIND" }),
    step("STAGE_CHANGED", { field: "stage", fromValue: "NEGOTIATION", toValue: "LOST", note: "PRICE_TOO_HIGH" }),
    step("CREATED", { field: "source", toValue: "Phone", isSystemActor: true, actorName: "Social" }),
  ];
  render(page());
  const rows = openRow("History").getAllByRole("listitem").map((row) => row.textContent);
  expect(rows[0]).toContain("Changed: The reasonFrom The price was too high to Changed their mind");
  expect(rows[1]).toContain("From Agreeing a price to Did not buyThe price was too high");
  expect(rows[2]).toContain("AutoFlow, by itself");
});
