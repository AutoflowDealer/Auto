/** One lead's page, with the real page, words and permissions. Only Convex, the address and the toasts are replaced. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  /** What happens at the server while a change is being saved. */
  meanwhile: null as ((name: string) => void) | null,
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
  const write = (ref: never) => async (args: unknown) => {
    const name = getFunctionName(ref);
    state.sent.push({ name, args });
    state.meanwhile?.(name);
  };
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
  Object.assign(state, { permissions: EVERYTHING, asked: [], sent: [], said: [], meanwhile: null });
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

test("someone whose waiting messages are all older than those sent still waits", () => {
  state.answers["leads:customerMessages"] = { total: 40, waitingCount: 2, unansweredCount: 2, messages: [written("b", 1, false), written("a", 3, false)] };
  render(page());
  expect(now().querySelector("h2")?.textContent).toBe("Reply. They have waited at least 3 days.");
});

test("nothing is said to be needed before the tasks were read", () => {
  state.answers["customers:getRelations"] = undefined;
  render(page());
  expect(document.body.textContent).not.toContain("Nothing is needed now");
  cleanup();
  state.answers["customers:getRelations"] = new Error("no tasks");
  render(page());
  expect(now().textContent).toContain("The tasks could not be read, so something may be due.");
  expect(within(now()).getByRole("button", { name: "Try again" })).toBeTruthy();
  cleanup();
  // Someone who may not see the tasks is told only about the messages.
  state.permissions = EVERYTHING.filter((one) => one !== "view:customers");
  render(page());
  expect(now().textContent).not.toContain("Nothing is needed now");
});

test("a history cut at its limit does not say there are no notes", () => {
  state.answers["leadActivities:listForLead"] = Array.from({ length: 200 }, (_, at) => step("STAGE_CHANGED", { at }));
  render(page());
  expect(document.body.textContent).toContain("No notes in the latest 200 steps");});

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

test("a confirmed Ads contact moves the lead forward while an unanswered message still takes priority", () => {
  state.answers["leads:get"] = theLead({
    stage: "NEW", _creationTime: Date.now() - 9 * DAY, updatedAt: undefined, workedAt: Date.now(), needsFirstCall: false,
  });
  const view = render(page());
  expect(now().textContent).toContain("Moving along. Updated less than an hour ago.");
  state.answers["leads:customerMessages"] = { total: 1, waitingCount: 1, unansweredCount: 1, messages: [written("a", 1, true)] };
  view.rerender(page());
  expect(now().textContent).toContain("Reply.");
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

const NOT_HERE = "Lead not found in this organization.";
/** The page as a colleague's change leaves it. */
function changed(view: ReturnType<typeof render>, lead: unknown) {
  state.answers["leads:get"] = lead;
  view.rerender(page());
}

test.each(["LOST", "RESERVED", "WON"])("a call or a test drive never moves a lead that a colleague just set to %s", async (stage) => {
  state.answers["leads:get"] = theLead({ stage: "NEW" });
  const view = render(page());
  press("Record what happened");
  fireEvent.click(dialog().getByRole("radio", { name: "We spoke" }));
  // The colleague saves while the note is on its way.
  state.meanwhile = (name) => name === "leads:addNote" && act(() => changed(view, theLead({ stage })));
  press("Record", dialog());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(state.sent.map(({ name }) => name)).toEqual(["leads:addNote"]);

  // And here before the time is saved.
  state.sent = [];
  state.meanwhile = null;
  changed(view, theLead({ stage: "CONTACTED" }));
  press("Set a time");
  changed(view, theLead({ stage }));
  press("Set the time", dialog());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(state.sent.map(({ name }) => name)).toEqual(["tasks:create"]);
});

test("a test drive moves on a lead that was not that far yet", async () => {
  state.answers["leads:get"] = theLead({ stage: "NEW" });
  render(page());
  press("Set a time");
  press("Set the time", dialog());
  await waitFor(() => expect(state.sent.map(({ name }) => name)).toEqual(["tasks:create", "leads:update"]));
  expect(state.sent[1].args).toEqual({ orgId: "org1", leadId: "l1", stage: "TEST_DRIVE" });
});

/** The server refuses this write once; `sentNames` is what was asked of it, in order. */
function refuseOnce(write: string) {
  state.meanwhile = (name) => {
    if (name !== write) return;
    state.meanwhile = null;
    throw new Error("The server is not answering");
  };
}
const sentNames = () => state.sent.map(({ name }) => name);

test.each([
  ["leads:update", "The stage was not changed."],
  ["tasks:create", "The task to call again was not added."],
])("when %s fails after a call was recorded, the form stays and a second try does only that", async (write, missing) => {
  state.answers["leads:get"] = theLead({ stage: "NEW" });
  render(page());
  press("Record what happened");
  fireEvent.click(dialog().getByRole("radio", { name: "We spoke" }));
  fireEvent.click(dialog().getByRole("radio", { name: "Tomorrow" }));
  refuseOnce(write);
  press("Record", dialog());
  await waitFor(() => expect(dialog().getByRole("status").textContent).toBe(`The note was saved. ${missing}`));
  // The other one was still tried, and what was entered is still to be seen.
  expect(sentNames()).toEqual(["leads:addNote", "leads:update", "tasks:create"]);
  expect(dialog().getByRole("radio", { name: "Tomorrow" })).toHaveProperty("checked", true);
  state.sent = [];
  press("Try the rest again", dialog());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(sentNames()).toEqual([write]);
});

/** A call was recorded, and its task to call again was refused. */
async function refusedFollowUp() {
  state.answers["leads:get"] = theLead({ stage: "NEW" });
  const view = render(page());
  press("Record what happened");
  fireEvent.click(dialog().getByRole("radio", { name: "We spoke" }));
  fireEvent.click(dialog().getByRole("radio", { name: "Tomorrow" }));
  refuseOnce("tasks:create");
  press("Record", dialog());
  await waitFor(() => expect(dialog().getByRole("status")).toBeTruthy());
  state.sent = [];
  return view;
}

test("a refused follow-up can be dropped, and the note is not written again", async () => {
  await refusedFollowUp();
  // What was saved is locked; what was refused is not.
  expect(dialog().getByRole("radio", { name: "We spoke" }).matches(":disabled")).toBe(true);
  fireEvent.click(dialog().getByRole("radio", { name: "No" }));
  press("Try the rest again", dialog());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(sentNames()).toEqual([]);
});

test("a second try at a follow-up uses the day chosen now and the lead as it is now", async () => {
  const view = await refusedFollowUp();
  changed(view, theLead({ customerId: "c2", assignedUserId: "me", assignedUser: { _id: "me", name: "Rami" } }));
  fireEvent.click(dialog().getByRole("radio", { name: "In a week" }));
  press("Try the rest again", dialog());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(sentNames()).toEqual(["tasks:create"]);
  const { assignedTo, customerId, dueDate } = state.sent[0].args as { assignedTo: string; customerId: string; dueDate: number };
  expect({ assignedTo, customerId }).toEqual({ assignedTo: "me", customerId: "c2" });
  expect(dueDate - Date.now()).toBeGreaterThan(5 * DAY);
});

test("the form names the customer the follow-up is now for", async () => {
  const view = await refusedFollowUp();
  changed(view, theLead({ customerId: "c2", customer: { _id: "c2", firstName: "Sara", lastName: "Ali" } }));
  expect(dialog().getByText("Sara Ali")).toBeTruthy();
  expect(dialog().queryByText("Dana Omar")).toBeNull();
});

test("a chosen follow-up is not dropped when the dealership's clock goes missing, unless the person drops it", async () => {
  const view = await refusedFollowUp();
  state.answers["orgSettings:get"] = null;
  view.rerender(page());
  press("Try the rest again", dialog());
  expect(await dialog().findByText(/We could not read the dealership's time zone/)).toBeTruthy();
  expect(state.sent).toEqual([]);
  fireEvent.click(dialog().getByRole("radio", { name: "No" }));
  press("Try the rest again", dialog());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(state.sent).toEqual([]);
});

test("when the stage fails after a drive time was set, the form stays and a second try adds no second task", async () => {
  state.answers["leads:get"] = theLead({ stage: "NEW" });
  render(page());
  press("Set a time");
  refuseOnce("leads:update");
  press("Set the time", dialog());
  await waitFor(() => expect(dialog().getByRole("status").textContent).toBe("The task was added, but the stage was not changed"));
  state.sent = [];
  press("Try the rest again", dialog());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(sentNames()).toEqual(["leads:update"]);
});

function openStages() {
  openRow("How far along");
  press("Change the stage");
}

test("a stage that was not changed sends nothing", async () => {
  render(page());
  openStages();
  press("Save", dialog());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(state.sent).toEqual([]);
});

test("a stage a colleague changed under the open form is said, and has to be chosen again", async () => {
  const view = render(page());
  openStages();
  fireEvent.click(dialog().getByRole("radio", { name: "Agreeing a price" }));
  changed(view, theLead({ stage: "RESERVED" }));
  expect(dialog().getByRole("status").textContent).toContain("The stage was changed to “Car held” while this was open.");
  expect(dialog().queryByRole("radio", { checked: true })).toBeNull();
  press("Save", dialog());
  await waitFor(() => expect(dialog().getByRole("alert").textContent).toContain("Choose a stage."));
  expect(state.sent).toEqual([]);
  fireEvent.click(dialog().getByRole("radio", { name: "Agreeing a price" }));
  press("Save", dialog());
  await waitFor(() => expect(state.sent).toEqual([{ name: "leads:update", args: { orgId: "org1", leadId: "l1", stage: "NEGOTIATION" } }]));
});

test("the person's own new stage is not taken for a colleague's", async () => {
  const view = render(page());
  openStages();
  const said: (string | null | undefined)[] = [];
  state.meanwhile = () => {
    act(() => changed(view, theLead({ stage: "NEGOTIATION" })));
    said.push(dialog().queryByRole("status")?.textContent);
  };
  fireEvent.click(dialog().getByRole("radio", { name: "Agreeing a price" }));
  press("Save", dialog());
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(said).toEqual([undefined]);
});

test("after a save that failed, a colleague's move to the same stage is said", async () => {
  const view = render(page());
  openStages();
  state.meanwhile = () => {
    throw new Error("The server is not answering");
  };
  fireEvent.click(dialog().getByRole("radio", { name: "Agreeing a price" }));
  press("Save", dialog());
  await waitFor(() => expect(state.said).toHaveLength(1));
  changed(view, theLead({ stage: "NEGOTIATION" }));
  expect(dialog().getByRole("status").textContent).toContain("The stage was changed to “Agreeing a price” while this was open.");
});

test("a lead that was closed under the open form cannot be moved from it", () => {
  const view = render(page());
  openStages();
  changed(view, theLead({ stage: "LOST" }));
  expect(dialog().getByText(/“Did not buy”/)).toBeTruthy();
  expect(dialog().queryByRole("button", { name: "Save" })).toBeNull();
});

const direct = { _id: "e1", _creationTime: 1, kind: "dm", platform: "instagram", text: "Is it there?", senderDisplayName: "Dana", vehicleId: "v1" };
const comment = { ...direct, _id: "e2", kind: "comment", text: "Price?" };
function waitingLead() {
  state.answers["leads:customerMessages"] = { total: 1, waitingCount: 1, unansweredCount: 1, messages: [written("a", 1, true)] };
  state.answers["socialInbox:listEventsForCustomer"] = [direct, comment];
  return render(page());
}
const messageBox = () => dialog().getByPlaceholderText<HTMLTextAreaElement>("Write a message...");
const replyBox = () => dialog().getByPlaceholderText<HTMLInputElement>("Write a reply...");

test.each([
  ["got another customer", theLead({ customerId: "c2", customer: { _id: "c2", firstName: "Sara", lastName: "Ali" } }), /changed to .*Sara Ali/],
  ["was removed", new Error(NOT_HERE), /was removed from the list/],
  ["could not be read again", new Error("The server is not answering"), /could not check this lead/],
])("an open chat of a lead that %s sends nothing more and keeps what was typed", async (_, lead, why) => {
  const view = waitingLead();
  press("Open the chat and reply");
  fireEvent.change(messageBox(), { target: { value: "Yes, it is" } });
  fireEvent.change(replyBox(), { target: { value: "Ask us in private" } });
  changed(view, lead);
  expect(dialog().getByText(why)).toBeTruthy();
  expect([messageBox().value, replyBox().value]).toEqual(["Yes, it is", "Ask us in private"]);
  fireEvent.keyDown(messageBox(), { key: "Enter" });
  for (const send of dialog().getAllByRole<HTMLButtonElement>("button", { name: /Send to|Public/ })) {
    expect(send.disabled).toBe(true);
    fireEvent.click(send);
  }
  expect(state.sent).toEqual([]);
});

test("a form that is open when a colleague removes the lead keeps what was typed", () => {
  const view = render(page());
  openRow("Team notes");
  press("Write a note");
  fireEvent.change(dialog().getByRole("textbox"), { target: { value: "Wants it in white" } });
  changed(view, new Error(NOT_HERE));
  expect(dialog().getByRole<HTMLTextAreaElement>("textbox").value).toBe("Wants it in white");
});

test("closing the row of the chat does not throw away a reply that was begun", () => {
  waitingLead();
  const row = openRow("The chat");
  fireEvent.change(row.getByRole("textbox"), { target: { value: "Yes, it is" } });
  const details = screen.getByText("The chat", { selector: "summary span" }).closest("details")!;
  details.open = false;
  fireEvent(details, new Event("toggle"));
  expect(openRow("The chat").getByRole<HTMLTextAreaElement>("textbox").value).toBe("Yes, it is");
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
