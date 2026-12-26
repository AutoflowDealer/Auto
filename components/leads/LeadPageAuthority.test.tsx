/** The list of leads, with the real page, words and permissions. Only Convex, the address and the toasts are replaced. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import LeadsPage from "@/app/(dashboard)/[orgId]/leads/page";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { ADD_LEAD, LEADS } from "@/playwright/fixtures/leadsScreen";

const DAY = 24 * 60 * 60 * 1000;
const EVERYTHING = ["view:org", "view:leads", "create:leads", "edit:leads", "delete:leads", "view:users", "view:customers", "view:vehicles", "view:tasks", "create:tasks"];
const state = vi.hoisted(() => ({
  permissions: [] as string[],
  address: "",
  leads: [] as Record<string, unknown>[],
  status: "Exhausted",
  waiting: null as unknown,
  cachedQuiet: null as Map<string, unknown> | null,
  asked: [] as string[],
  sent: [] as { name: string; args: unknown }[],
  refuse: "",
  said: [] as string[],
}));
vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const people = [{ userId: "me", userName: "Rami" }, { userId: "lina", userName: "Lina" }];
  const guards: Record<string, string> = {
    "customers:selectorOptions": "view:customers", "customers:get": "view:customers", "vehicles:selectorOptions": "view:vehicles",
    "vehicles:listAll": "view:vehicles", "memberships:list": "view:users", "customers:getRelations": "view:customers",
  };
  function read(ref: never, args: unknown): unknown {
    if (args === "skip") return undefined;
    const name = getFunctionName(ref);
    state.asked.push(name);
    if (guards[name] && !state.permissions.includes(guards[name])) return new Error("Refused: " + name);
    switch (name) {
      case "organizations:listMine": return [{ _id: "org1", name: "Synthetic Dealer" }];
      case "memberships:getMyMembership": return { userId: "me", roleName: "Synthetic", permissions: state.permissions };
      case "leads:list": {
        const { stage } = args as { stage?: string };
        return state.leads.filter((lead) => !stage || lead.stage === stage);
      }
      case "leadReplies:waiting": return state.waiting;
      case "dashboardShowroom:quietLeads": {
        const key = JSON.stringify(args);
        if (state.cachedQuiet?.has(key)) return state.cachedQuiet.get(key);
        const open = state.leads.filter(({ stage }) => stage !== "WON" && stage !== "LOST");
        const quiet = open.filter(({ workedAt, updatedAt }) => Date.now() - Number(workedAt ?? updatedAt) >= 7 * 86_400_000);
        const future = open.map(({ workedAt, updatedAt }) => Number(workedAt ?? updatedAt) + 7 * DAY).filter((at) => at > Date.now());
        const result = {
          activeCount: open.length, quietCount: quiet.length, unassignedQuietCount: quiet.filter((row) => !row.assignedUserId).length,
          longestQuietDays: null, nextQuietAt: future.length ? Math.min(...future) : undefined, complete: true,
        };
        state.cachedQuiet?.set(key, result);
        return result;
      }
      case "memberships:list": return people;
      case "customers:get": return { firstName: "Dana", lastName: "Omar" };
      case "customers:selectorOptions": case "vehicles:selectorOptions": case "orgPipelineStages:list": case "orgCustomFields:list":
      case "socialInbox:listEventsForCustomer": return [];
      default: return null;
    }
  }
  const query = (ref: never, args: unknown) => {
    const answer = read(ref, args);
    if (answer instanceof Error) throw answer;
    return answer;
  };
  const write = (ref: never) => async (args: { leadId?: string }) => {
    state.sent.push({ name: getFunctionName(ref), args });
    if (state.refuse && args.leadId === state.refuse) throw new Error("This lead already bought.");
    return "new1";
  };
  return {
    useConvexAuth: () => ({ isAuthenticated: true }),
    useQuery: query,
    useQueries: (asked: Record<string, { query: never; args: unknown }>) =>
      Object.fromEntries(Object.entries(asked).map(([key, one]) => [key, read(one.query, one.args)])),
    usePaginatedQuery: (ref: never, args: unknown) => ({ results: query(ref, args) ?? [], status: getFunctionName(ref) === "leads:list" ? state.status : "Exhausted", loadMore: () => {} }),
    useMutation: write,
    useAction: write,
  };
});
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org1" }), usePathname: () => "/org1/leads",
  useSearchParams: () => new URLSearchParams(state.address), useRouter: () => ({ replace: () => {}, push: () => {} }),
}));
vi.mock("@/components/ui/sonner", () => {
  const say = (text: string) => state.said.push(text);
  return { toast: { success: say, error: say, warning: say } };
});

const lead = (id: string, more: Record<string, unknown> = {}) => ({
  _id: id, _creationTime: Date.now() - 2 * DAY, updatedAt: Date.now() - DAY, customerId: "k-" + id, stage: "CONTACTED", source: "Phone",
  customerName: id, vehicleId: "v1", vehicleSummary: "2021 Kia K5", assignedUserName: null, ...more,
});
const waits = (leadId: string, days: number, more = {}) => ({ leadId, waitingSince: Date.now() - days * DAY - 1000, capped: false, unansweredCount: 1, ...more });

beforeEach(() => {
  Object.assign(state, { permissions: EVERYTHING, address: "", status: "Exhausted", asked: [], sent: [], refuse: "", said: [] });
  state.leads = [
    lead("Anas", { assignedUserId: "lina", assignedUserName: "Lina" }),
    lead("Basel", { stage: "NEW" }),
    lead("Omar", { assignedUserId: "me", assignedUserName: "Rami" }),
    lead("Quiet", { updatedAt: Date.now() - 40 * DAY }),
    lead("Bought", { stage: "WON" }),
    lead("Lost", { stage: "LOST", lostReason: "PRICE_TOO_HIGH", lostAt: Date.now() }),
  ];
  state.waiting = { complete: true, leads: [waits("Anas", 1), waits("Omar", 3)] };
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: () => {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  // jsdom has no CSS.escape; every browser the page supports does.
  vi.stubGlobal("CSS", { escape: (text: string) => text });
  vi.spyOn(console, "error").mockImplementation(() => {});
  Element.prototype.scrollIntoView = () => {};
});
afterEach(() => {
  state.cachedQuiet = null;
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
test("confirmed Ads contact on a new lead shows recent work instead of quiet or first call", () => {
  state.leads = [lead("Dana", { stage: "NEW", _creationTime: Date.now() - 9 * DAY, updatedAt: undefined, workedAt: Date.now(), needsFirstCall: false })];
  state.waiting = { complete: true, leads: [] };
  render(page());
  expect(document.body.textContent).toContain("Updated less than an hour ago");
  expect(document.body.textContent).not.toContain("no first call recorded");
  expect(document.body.textContent).not.toContain("No update for");
});

const page = () => <OrgProvider><LanguageProvider><LeadsPage /></LanguageProvider></OrgProvider>;
const press = (name: string | RegExp, within_: Pick<typeof screen, "getByRole"> = screen) => fireEvent.click(within_.getByRole("button", { name }));
const dialog = () => within(screen.getByRole("dialog"));
const top = () => document.querySelector<HTMLElement>("section[aria-labelledby=lead-status]")!;
const plain = (text: string | null) => (text ?? "").replace(/[\u2068\u2069]/g, "");

test("an idle tab refreshes the cached headline when a confirmed contact turns seven days old", () => {
  vi.useFakeTimers();
  try {
    const boundary = Date.UTC(2027, 0, 12, 9);
    vi.setSystemTime(boundary - 120_000);
    state.leads = [lead("Dana", { stage: "NEW", _creationTime: boundary - 16 * DAY,
      updatedAt: undefined, workedAt: boundary - 7 * DAY, needsFirstCall: false })];
    state.waiting = { complete: true, leads: [] };
    state.cachedQuiet = new Map();
    render(page());
    expect(top().textContent).not.toContain("no update for a week");
    act(() => vi.advanceTimersByTime(60_000));
    expect(state.cachedQuiet.size).toBe(1);
    act(() => vi.advanceTimersByTime(60_000));
    expect(top().textContent).toContain("1 lead has had no update for a week");
    expect(state.cachedQuiet.size).toBe(2);
  } finally {
    vi.useRealTimers();
  }
});

test("a delayed quiet refresh and retry keep an open draft mounted", () => {
  vi.useFakeTimers();
  try {
    const boundary = Date.UTC(2027, 0, 12, 9);
    vi.setSystemTime(boundary - 60_000);
    state.leads = [lead("Dana", { workedAt: boundary - 7 * DAY })];
    state.waiting = { complete: true, leads: [] };
    state.cachedQuiet = new Map();
    const view = render(page());
    press("Add a lead");
    const note = () => dialog().getByRole("textbox", { name: /Note/ });
    fireEvent.change(note(), { target: { value: "Wants a red one" } });
    const key = JSON.stringify({ orgId: "org1", refreshKey: boundary / 60_000 });
    state.cachedQuiet.set(key, undefined);
    act(() => vi.advanceTimersByTime(60_000));
    expect(note()).toHaveProperty("value", "Wants a red one");
    expect(document.body.textContent).not.toContain("Nothing is needed now");

    expect(screen.getByText("Loading the leads", { selector: "output" })).toBeTruthy();

    // A server clock slightly behind this tab can still answer with the expired count.
    state.cachedQuiet.set(key, { activeCount: 1, quietCount: 0, nextQuietAt: boundary, complete: true });
    view.rerender(page());
    expect(document.body.textContent).not.toContain("Nothing is needed now");
    expect(note()).toHaveProperty("value", "Wants a red one");
    state.cachedQuiet.set(key, new Error("Delayed quiet count"));
    view.rerender(page());
    expect(note()).toHaveProperty("value", "Wants a red one");
    const retry = top().querySelector("button");
    if (!retry) throw new Error("Missing retry button");
    fireEvent.click(retry);
    expect(note()).toHaveProperty("value", "Wants a red one");
    state.cachedQuiet.delete(key);
    act(() => vi.advanceTimersByTime(50));
    expect(top().textContent).toContain("1 lead has had no update for a week");
    expect(note()).toHaveProperty("value", "Wants a red one");
  } finally {
    vi.useRealTimers();
  }
});

test("the page starts with whose turn it is, who has waited longest, and one way to answer them", () => {
  render(page());
  expect(plain(top().textContent)).toContain("Your turn: Omar has waited 3 days");
  expect(top().querySelector("h2")?.textContent).toBe("2 of 4 leads are waiting for our reply.");
  press(/Reply to .*Omar/);
  expect(screen.getByRole("dialog", { name: "Omar" })).toBeTruthy();
  expect(state.asked).toContain("socialInbox:listEventsForCustomer");
});

test("a chat stops when its lead leaves a list that is not fully read", () => {
  state.status = "CanLoadMore";
  const view = render(page());
  press(/Reply to .*Omar/);
  expect(dialog().queryByText(/We could not check this lead/)).toBeNull();
  state.leads = state.leads.filter(({ _id }) => _id !== "Omar");
  view.rerender(page());
  expect(dialog().getByText(/We could not check this lead/)).toBeTruthy();
});

test("the rows follow the same order: waiting, new, not updated, moving", () => {
  state.leads.push(lead("Moving"));
  render(page());
  expect(screen.getAllByRole("heading", { level: 3 }).map((one) => one.textContent)).toEqual([
    "Waiting for our reply, the longest first", "New, waiting for a first call", "No update for a week or more", "Moving along",
  ]);
  const waiting = within(screen.getByRole("region", { name: "Waiting for our reply, the longest first" }));
  expect(waiting.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/org1/leads/Omar", "/org1/leads/Anas"]);
});

test.each([
  ["not every chat was read", { complete: false, leads: [] }, "Not every chat was checked. Someone else may be waiting too."],
  ["the chats could not be read", new Error("no chats"), "We could not check whether someone is waiting for a reply."],
])("when %s, the page says so and never that nobody is waiting", (_, answer, words) => {
  state.leads = [lead("Anas", { assignedUserId: "lina" })];
  state.waiting = answer;
  render(page());
  expect(top().textContent).toContain(words);
  expect(screen.queryByText(/nobody is waiting/)).toBeNull();
  expect(screen.getAllByRole("link", { name: /Anas/ }).length).toBeGreaterThan(0);
});

test("the Waiting filter withholds its total through an incomplete chat read and retry", () => {
  vi.useFakeTimers();
  try {
    state.leads = [lead("Anas")];
    state.waiting = { complete: true, leads: [waits("Anas", 2)] };
    const view = render(page());
    press(/^Waiting/);
    state.waiting = new Error("no chats");
    view.rerender(page());
    expect(document.body.textContent).not.toContain("Nobody matches.");
    press("Try again");
    expect(document.body.textContent).toContain("Loading the leads");
    expect(document.body.textContent).not.toContain("Nobody matches.");
    state.waiting = { complete: true, leads: [] };
    act(() => vi.advanceTimersByTime(50));
    expect(document.body.textContent).toContain("Nobody matches.");
  } finally {
    vi.useRealTimers();
  }
});

test("with everything read and nothing to do, the page is calm", () => {
  state.leads = [lead("Anas", { assignedUserId: "lina" })];
  state.waiting = { complete: true, leads: [] };
  render(page());
  expect(top().textContent).toContain("Nothing is needed now");
  expect(top().querySelector("h2")?.textContent).toBe("You have 1 lead, and nobody is waiting.");
});

test("someone who may only look sees the team's leads, no way to change them, and asks for nothing guarded", () => {
  state.permissions = ["view:org", "view:leads"];
  render(page());
  expect(screen.getAllByRole("link", { name: /Omar/ }).length).toBeGreaterThan(0);
  for (const name of ["Add a lead", "Choose several", /Give/, /Reply to/]) expect(screen.queryByRole("button", { name })).toBeNull();
  // The one who waited longest can still be opened and read.
  expect(screen.getByRole("link", { name: "Open the one who has waited longest" }).getAttribute("href")).toBe("/org1/leads/Omar");
  for (const guarded of ["memberships:list", "customers:selectorOptions", "customers:get", "vehicles:listAll"]) expect(state.asked).not.toContain(guarded);
});

test("adding opens the real form, and losing the permission takes it away", () => {
  const view = render(page());
  press("Add a lead");
  expect(screen.getByRole("dialog", { name: "Add a lead" })).toBeTruthy();
  state.permissions = ["view:org", "view:leads"];
  view.rerender(<OrgProvider><LanguageProvider><LeadsPage /></LanguageProvider></OrgProvider>);
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a link from a customer opens the form with them in it, only for someone who may add", () => {
  state.address = "customerId=k1";
  const { unmount } = render(page());
  expect(dialog().getByText("Dana Omar")).toBeTruthy();
  unmount();
  state.permissions = ["view:org", "view:leads"];
  render(page());
  expect(screen.queryByRole("dialog")).toBeNull();
});

test.each(["en", "ar"])("the browser tests' add button is the one a creator has and a reader has not (%s)", (language) => {
  vi.stubGlobal("localStorage", { getItem: () => language, setItem: () => {} });
  const { unmount } = render(page());
  expect(screen.getAllByRole("button", { name: ADD_LEAD })).toHaveLength(1);
  unmount();
  state.permissions = EVERYTHING.filter((one) => one !== "create:leads");
  render(page());
  expect(screen.queryByRole("button", { name: ADD_LEAD })).toBeNull();
});

test("the browser tests find one lead by the name of its customer", () => {
  render(page());
  fireEvent.change(screen.getByRole("searchbox", { name: LEADS.search }), { target: { value: "Basel" } });
  const list = within(screen.getByRole("region", { name: LEADS.list }));
  expect(list.getAllByRole("listitem")).toHaveLength(1);
  expect(list.getByRole("link", { name: "Basel" }).getAttribute("href")).toBe("/org1/leads/Basel");
});

test("a link used while a form is open keeps the form as typed and says why no other opened", () => {
  const view = render(page());
  press("Add a lead");
  fireEvent.change(dialog().getByRole("textbox", { name: /Note/ }), { target: { value: "Wants a red one" } });
  state.address = "customerId=k1";
  view.rerender(page());
  expect(dialog().getByRole("textbox", { name: /Note/ })).toHaveProperty("value", "Wants a red one");
  expect(dialog().queryByText("Dana Omar")).toBeNull();
  expect(state.said).toEqual([expect.stringMatching(/use the link again/)]);
});
test("the same link opens the form when the page is already open, once each time", () => {
  const view = render(page());
  expect(screen.queryByRole("dialog")).toBeNull();
  state.address = "customerId=k1";
  view.rerender(page());
  expect(dialog().getByText("Dana Omar")).toBeTruthy();
  press("Close", dialog());
  view.rerender(page());
  expect(screen.queryByRole("dialog")).toBeNull();
  state.address = "";
  view.rerender(page());
  state.address = "customerId=k1";
  view.rerender(page());
  expect(screen.getByRole("dialog")).toBeTruthy();
});

test("the board moves a lead with a button, and closing a lead by hand is not offered there", async () => {
  render(page());
  press("By stage");
  press(/Change the stage of .*Basel/);
  expect(dialog().queryByRole("radio", { name: "Bought" })).toBeNull();
  fireEvent.click(dialog().getByRole("radio", { name: "Likes a car" }));
  press("Save", dialog());
  await waitFor(() => expect(state.sent).toEqual([{ name: "leads:update", args: { orgId: "org1", leadId: "Basel", stage: "INTERESTED" } }]));
});

test("several are changed with one write each, and one the server refused keeps the dialog open", async () => {
  render(page());
  press("Choose several");
  for (const name of ["Choose Anas", "Choose Omar"]) fireEvent.click(screen.getByRole("checkbox", { name }));
  press("Will not buy");
  press("Record", dialog());
  await dialog().findByRole("button", { name: "Record" });
  expect(state.sent).toEqual([]);
  expect(dialog().getByRole("alert").textContent).toBe("Choose a reason.");

  state.refuse = "Omar";
  fireEvent.click(dialog().getByRole("radio", { name: "Stopped replying" }));
  press("Record", dialog());
  await waitFor(() => expect(state.said).toEqual(["1 was not changed. This lead already bought."]));
  // One write each; which goes first means nothing.
  expect(state.sent).toHaveLength(2);
  expect(state.sent.map(({ args }) => args)).toEqual(expect.arrayContaining([
    { orgId: "org1", leadId: "Omar", reason: "STOPPED_REPLYING" },
    { orgId: "org1", leadId: "Anas", reason: "STOPPED_REPLYING" },
  ]));
  expect(screen.getByRole("dialog")).toBeTruthy();
});

test("when one of several is refused a new stage, the ones that did move are not put down to a colleague", async () => {
  const view = render(page());
  press("Choose several");
  for (const name of ["Choose Anas", "Choose Omar"]) fireEvent.click(screen.getByRole("checkbox", { name }));
  press("Change the stage");
  state.refuse = "Omar";
  fireEvent.click(dialog().getByRole("radio", { name: "Agreeing a price" }));
  press("Save", dialog());
  await waitFor(() => expect(state.said).toEqual(["1 was not changed. This lead already bought."]));
  state.leads = state.leads.map((one) => (one._id === "Anas" ? { ...one, stage: "NEGOTIATION" } : one));
  view.rerender(page());
  expect(dialog().queryByText(/Someone changed the stage/)).toBeNull();
  expect(dialog().queryByRole("status")).toBeNull();
});

test("a row a filter hides is no longer among those to change", () => {
  render(page());
  press("Choose several");
  fireEvent.click(screen.getByRole("checkbox", { name: "Choose Anas" }));
  const chosen = () => screen.queryByText("1 person", { selector: "[role=status]" });
  expect(chosen()).toBeTruthy();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Omar" } });
  expect(chosen()).toBeNull();
  expect(screen.queryByRole("button", { name: "Will not buy" })).toBeNull();
});

test("who did not buy is read when asked for, with why, and can be followed up again", async () => {
  render(page());
  expect(screen.queryByText("The price was too high", { exact: false })).toBeNull();
  const row = screen.getByText("Those who did not buy").closest("details")!;
  row.open = true;
  fireEvent(row, new Event("toggle"));
  expect(within(row).getAllByText(/The price was too high/).length).toBeGreaterThan(0);
  press(/Follow up again/, within(row));
  press("Follow up again", dialog());
  // Nobody was chosen, so nobody is sent: the server keeps whoever had them.
  await waitFor(() => expect(state.sent).toEqual([{ name: "leadLifecycle:bringBack", args: { orgId: "org1", leadId: "Lost", action: "reopen", assignedUserId: undefined } }]));
});

test("tidying up never offers someone who waits for a reply", () => {
  state.leads = [lead("Quiet", { updatedAt: Date.now() - 40 * DAY }), lead("Omar", { updatedAt: Date.now() - 60 * DAY })];
  state.waiting = { complete: true, leads: [waits("Omar", 3)] };
  const { unmount } = render(page());
  expect(screen.getByText("1 has had no update for 30 days or more")).toBeTruthy();
  unmount();
  // Without the chats nobody knows who that is.
  state.waiting = new Error("no chats");
  render(page());
  expect(screen.queryByText("Tidy the list")).toBeNull();
});

test.each([
  ["some chats were not read", { complete: false, leads: [] }],
  ["a chat was not read to its end", { complete: true, leads: [{ leadId: "Omar", waitingSince: null, capped: true, unansweredCount: 0 }] }],
])("when %s, nobody is said to be free of waiting and whoever may wait is not tidied away", (_, answer) => {
  state.leads = [lead("Quiet", { updatedAt: Date.now() - 40 * DAY }), lead("Omar", { updatedAt: Date.now() - 60 * DAY })];
  state.waiting = answer;
  render(page());
  expect(screen.queryByRole("button", { name: /^Waiting.* 0$/ })).toBeNull();
  expect(top().textContent).not.toContain("nobody is waiting");
  expect(screen.queryByText("2 have had no update for 30 days or more")).toBeNull();
});

test("numbers are given only once every lead is loaded", () => {
  const { unmount } = render(page());
  expect(screen.getByRole("button", { name: "All 4" })).toBeTruthy();
  unmount();
  state.status = "LoadingMore";
  render(page());
  expect(screen.getByRole("button", { name: "All" })).toBeTruthy();
  expect(screen.getByText("Older leads are not shown yet.")).toBeTruthy();
});

test("links keep working: a kind of lead, and a lead that is no longer among the open ones", () => {
  state.address = "scope=quiet";
  const { unmount } = render(page());
  expect(screen.getByRole("button", { name: /Need a follow-up/, pressed: true })).toBeTruthy();
  unmount();
  state.address = "highlightId=Lost";
  render(page());
  expect(screen.getByRole("link", { name: "Open the lead" }).getAttribute("href")).toBe("/org1/leads/Lost");
});
