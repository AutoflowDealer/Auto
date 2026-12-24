import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { TopNav } from "@/components/layout/TopNav";
import { MessengerProvider } from "@/components/messages/MessengerContext";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";

const EVERYTHING = ["view:vehicles", "view:customers", "view:leads", "view:sales"];

const state = vi.hoisted(() => ({
  membership: undefined as undefined | { isSystemOwnerRole: boolean; permissions: string[] },
  /** What the server answers for each word; a word that is not here is still being searched. */
  answers: {} as Record<string, unknown>,
  asked: [] as unknown[],
  locale: "en",
  version: 0,
  listeners: new Set<() => void>(),
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  const { useSyncExternalStore } = await import("react");
  const subscribe = (listener: () => void) => {
    state.listeners.add(listener);
    return () => state.listeners.delete(listener);
  };
  const orgs = [{ _id: "org1", name: "Dealer" }];
  const none: unknown[] = [];
  return {
    useConvexAuth: () => ({ isAuthenticated: true }),
    useQuery: (ref: never, args: { query: string } | "skip") => {
      useSyncExternalStore(subscribe, () => state.version);
      const name = getFunctionName(ref);
      if (args === "skip") return undefined;
      if (name === "organizations:listMine") return orgs;
      if (name === "memberships:getMyMembership") return state.membership;
      if (name === "notifications:list") return none;
      if (name !== "search:globalSearch") return null;
      state.asked.push(args);
      const answer = state.answers[args.query];
      if (answer instanceof Error) throw answer;
      return answer;
    },
    // The approvals number of the bar around the window, still being read.
    useQueries: () => ({}),
    useMutation: () => vi.fn(),
    useAction: () => vi.fn(),
    usePaginatedQuery: () => ({ results: [], status: "Exhausted", loadMore: vi.fn() }),
  };
});
vi.mock("@clerk/nextjs", () => ({ UserButton: () => null }));
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org1" }),
  usePathname: () => "/org1/tasks",
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({ href, prefetch: _prefetch, onClick, ...rest }: Record<string, unknown> & { onClick?: (event: unknown) => void }) => (
    <a
      href={String(href)}
      onClick={(event) => {
        onClick?.(event);
        event.preventDefault();
      }}
      {...rest}
    />
  ),
}));

type Found = { vehicles?: object[]; customers?: object[]; leads?: object[]; deals?: object[] };
const found = (rows: Found = {}) => ({ vehicles: [], customers: [], leads: [], deals: [], ...rows });
const car = (id: string, facts: object = {}) => ({
  id, make: "Kia", model: `Rio ${id}`, year: 2021, vin: `KNADE22${id}00000001`, status: "AVAILABLE", ...facts,
});
const customer = (id: string, facts: object = {}) => ({
  id, firstName: "Sample", lastName: `Buyer ${id}`, phone: "0790000001", email: "buyer@example.com", ...facts,
});

const page = () =>
  render(
    <OrgProvider>
      <LanguageProvider>
        <MessengerProvider>
          <TopNav />
          <button type="button">on the page</button>
        </MessengerProvider>
      </LanguageProvider>
    </OrgProvider>,
  );
const pass = (ms: number) => act(() => vi.advanceTimersByTime(ms));
/** The server sends something new. */
const push = (change: () => void) =>
  act(() => {
    change();
    state.version++;
    state.listeners.forEach((listener) => listener());
  });
const press = (key: string, more: object = {}, on: Element | Window = window) => {
  fireEvent.keyDown(on, { key, ...more });
  pass(1);
};
const searchWindow = () => screen.queryByRole("dialog");
const box = () => within(screen.getByRole("dialog")).getByRole("textbox") as HTMLInputElement;
const type = (words: string) => fireEvent.change(box(), { target: { value: words } });
const search = (words: string) => {
  type(words);
  pass(400);
};
const openWindow = (permissions = EVERYTHING) => {
  state.membership = { isSystemOwnerRole: false, permissions };
  page();
  press("k", { ctrlKey: true });
};
const text = () => screen.getByRole("dialog").textContent;
const said = () => within(screen.getByRole("dialog")).getByRole("status").textContent;
const links = () => within(screen.getByRole("dialog")).queryAllByRole("link");
const opens = () => links().map((link) => link.getAttribute("href"));
const link = (name: RegExp) => within(screen.getByRole("dialog")).getByRole("link", { name });

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(state, { membership: { isSystemOwnerRole: false, permissions: EVERYTHING }, answers: {}, asked: [], locale: "en" });
  vi.stubGlobal("localStorage", { getItem: () => state.locale, setItem: () => {} });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("opening and closing", () => {
  test("the button in the bar opens the window with the keyboard in the box, and Esc gives it back to the button", () => {
    page();
    const [button] = screen.getAllByRole("button", { name: "Search for a car, a customer, or a deal" });
    button.focus();
    fireEvent.click(button);
    pass(1);
    expect(screen.getByRole("dialog", { name: "What are you looking for?" })).toBeTruthy();
    expect(document.activeElement).toBe(box());
    press("Escape", {}, box());
    expect(searchWindow()).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  test.each([
    ["Ctrl+K", { key: "k", ctrlKey: true }, true],
    ["Cmd+K", { key: "k", metaKey: true }, true],
    ["Ctrl+K with Caps Lock on", { key: "K", ctrlKey: true }, true],
    ["Ctrl+K on an Arabic keyboard", { key: "ن", code: "KeyK", ctrlKey: true }, true],
    ["the same place on a keyboard where it writes another Latin letter", { key: "t", code: "KeyK", ctrlKey: true }, false],
    ["Ctrl+Shift+K, which belongs to the browser", { key: "K", ctrlKey: true, shiftKey: true }, false],
    ["K alone", { key: "k" }, false],
  ])("%s", (_, { key, ...more }, opensIt) => {
    page();
    press(key, more);
    expect(searchWindow() !== null).toBe(opensIt);
  });

  test("the same keys close it, a key held down does nothing more, and the keyboard goes back to where it was", () => {
    page();
    const before = screen.getByRole("button", { name: "on the page" });
    before.focus();
    press("k", { ctrlKey: true });
    press("k", { ctrlKey: true, repeat: true });
    expect(searchWindow()).not.toBeNull();
    press("k", { ctrlKey: true });
    expect(searchWindow()).toBeNull();
    expect(document.activeElement).toBe(before);
  });

  test("when what opened it has left the page, the keyboard goes to the search button", () => {
    page();
    const passing = document.body.appendChild(document.createElement("button"));
    passing.focus();
    press("k", { ctrlKey: true });
    passing.remove();
    press("Escape", {}, box());
    expect(document.activeElement?.getAttribute("aria-haspopup")).toBe("dialog");
    expect(document.activeElement?.textContent).toContain("Search");
  });

  test("it opens empty each time", () => {
    openWindow();
    type("Kia");
    press("Escape", {}, box());
    press("k", { ctrlKey: true });
    expect(box().value).toBe("");
  });
});

describe("what the window says can be found", () => {
  test.each([
    ["everything", EVERYTHING, "Search for a car, a customer, or a deal"],
    ["cars only", ["view:vehicles"], "Search for a car"],
    ["customers only", ["view:customers"], "Search for a customer"],
    ["leads without customers finds nothing more", ["view:leads", "view:sales"], "Search for a deal"],
  ])("%s", (_, permissions, name) => {
    openWindow(permissions);
    expect(box().getAttribute("aria-label")).toBe(name);
    // It does not search by phone number or model, so it never says so.
    expect(text()).not.toMatch(/phone|model/i);
    expect(/car/i.test(text()!)).toBe(permissions.includes("view:vehicles"));
    expect(/lead/i.test(text()!)).toBe(permissions === EVERYTHING);
  });

  test("an owner finds everything, whatever the list of permissions holds", () => {
    state.membership = { isSystemOwnerRole: true, permissions: [] };
    page();
    expect(screen.getAllByRole("button", { name: "Search for a car, a customer, or a deal" })).toHaveLength(2);
  });

  test("someone who may find nothing sees no search button, and the keys open nothing", () => {
    openWindow(["view:finance", "view:leads"]);
    expect(screen.queryByRole("button", { name: /^Search/ })).toBeNull();
    expect(searchWindow()).toBeNull();
  });

  test("until the permissions are here it names no kind and asks for nothing", () => {
    state.membership = undefined;
    page();
    press("k", { ctrlKey: true });
    expect(box().getAttribute("aria-label")).toBe("Search");
    expect(text()).not.toMatch(/car|customer|deal|lead/i);
    search("Kia");
    expect(state.asked).toEqual([]);
    expect(said()).toBe("");
    state.answers.Kia = found({ vehicles: [car("1")] });
    push(() => (state.membership = { isSystemOwnerRole: false, permissions: ["view:vehicles"] }));
    expect(links()).toHaveLength(1);
  });
});

describe("results", () => {
  test("each row says what it is in words and opens the record itself", () => {
    state.answers["12"] = found({
      deals: [{ kind: "application", id: "app1", dealNumber: 12 }],
      vehicles: [
        car("1"),
        car("2", { status: "RESERVED", vin: "SOURCING-1766000000000" }),
        car("3", { status: "BRAND_NEW_CODE", vin: undefined }),
      ],
      customers: [customer("c1"), customer("c2", { phone: undefined, email: undefined })],
      leads: [
        { id: "l1", stage: "TEST_DRIVE", customerId: "c1", customerName: "Sample Buyer c1" },
        { id: "l2", stage: "BRAND_NEW_CODE", customerId: "c1", customerName: "" },
      ],
    });
    openWindow();
    search("12");
    const plain = (row: HTMLElement) => row.textContent!.replace(/[\u2068\u2069]/g, "");
    expect(links().map((row) => [plain(row), row.getAttribute("href")])).toEqual([
      ["D-000012Financed deal", "/org1/applications/app1/deal"],
      ["Kia Rio 1 2021For sale · VIN KNADE22100000001", "/org1/vehicles/1"],
      ["Kia Rio 2 2021Held", "/org1/vehicles/2"],
      ["Kia Rio 3 2021Unknown", "/org1/vehicles/3"],
      ["Sample Buyer c10790000001 · buyer@example.com", "/org1/customers?highlightId=c1"],
      ["Sample Buyer c2", "/org1/customers?highlightId=c2"],
      ["Sample Buyer c1Test drive", "/org1/leads/l1"],
      ["Unknown customerUnknown", "/org1/leads/l2"],
    ]);
    expect(within(screen.getByRole("dialog")).getAllByRole("list").map((list) => list.getAttribute("aria-labelledby")
      && document.getElementById(list.getAttribute("aria-labelledby")!)!.textContent)).toEqual(["Deals", "Cars", "Customers", "Leads"]);
    expect(said()?.replace(/[\u2068\u2069]/g, "")).toBe("8 results for “12”. There may be more");
  });

  test("a cash deal opens its sale", () => {
    state.answers["7"] = found({ deals: [{ kind: "sale", id: "sale1", dealNumber: 7 }] });
    openWindow();
    search("7");
    expect(opens()).toEqual(["/org1/sales/sale1/deal"]);
    expect(text()).toContain("Cash deal");
    expect(state.asked[0]).toEqual({ orgId: "org1", query: "7" });
  });

  test("five in a group say that no more are shown, with the way to the page; four do not", () => {
    state.answers.Kia = found({ vehicles: ["1", "2", "3", "4", "5"].map((id) => car(id)), customers: ["1", "2", "3", "4"].map((id) => customer(id)) });
    openWindow();
    search("Kia");
    expect(text()!.match(/up to five/g)).toHaveLength(1);
    expect(link(/Open the cars page/).getAttribute("href")).toBe("/org1/vehicles");
    expect(opens()).not.toContain("/org1/customers");
  });

  test("only a deal number is a complete answer: with names there may be more, however few came back", () => {
    state.answers.Kia = found({ vehicles: [car("1")] });
    state.answers["7"] = found({ deals: [{ kind: "sale", id: "sale1", dealNumber: 7 }] });
    openWindow();
    search("Kia");
    expect(said()).toMatch(/There may be more$/);
    search("7");
    expect(said()?.replace(/[\u2068\u2069]/g, "")).toBe("1 result for “7”");
  });

  test("a window that closed because nothing may be searched stays closed when the permission is back", () => {
    openWindow();
    push(() => (state.membership = { isSystemOwnerRole: false, permissions: [] }));
    expect(searchWindow()).toBeNull();
    push(() => (state.membership = { isSystemOwnerRole: false, permissions: EVERYTHING }));
    expect(searchWindow()).toBeNull();
  });

  test("opening a result closes the window; opening it in another tab does not", () => {
    state.answers.Kia = found({ vehicles: [car("1")] });
    openWindow();
    search("Kia");
    fireEvent.click(link(/Kia Rio/), { ctrlKey: true });
    expect(searchWindow()).not.toBeNull();
    fireEvent.click(link(/Kia Rio/));
    pass(1);
    expect(searchWindow()).toBeNull();
    // The old page is on its way out, so the keyboard waits at the search button.
    expect(document.activeElement?.getAttribute("aria-haspopup")).toBe("dialog");
  });

  test("the arrow keys go through the results and back to the box", () => {
    state.answers.Kia = found({ vehicles: [car("1"), car("2")], customers: [customer("1")] });
    openWindow();
    search("Kia");
    const rows = links();
    const down = () => press("ArrowDown", {}, document.activeElement!);
    const up = () => press("ArrowUp", {}, document.activeElement!);
    for (const row of rows) {
      down();
      expect(document.activeElement).toBe(row);
    }
    down();
    expect(document.activeElement).toBe(rows[2]);
    up();
    up();
    expect(document.activeElement).toBe(rows[0]);
    up();
    expect(document.activeElement).toBe(box());
  });

  test("a permission taken away while the window is open takes its rows away, whatever the server sent before", () => {
    state.answers["12"] = found({
      deals: [{ kind: "sale", id: "sale1", dealNumber: 12 }],
      vehicles: [car("1")],
      customers: [customer("1")],
      leads: [{ id: "l1", stage: "NEW", customerId: "1", customerName: "Sample Buyer 1" }],
    });
    openWindow();
    search("12");
    expect(links()).toHaveLength(4);
    push(() => (state.membership = { isSystemOwnerRole: false, permissions: ["view:vehicles", "view:leads"] }));
    expect(opens()).toEqual(["/org1/vehicles/1"]);
    expect(text()).not.toMatch(/Sample Buyer|D-000012/);
  });
});

describe("while searching", () => {
  test("the results of the word before stay, marked as such, until the new ones are here", () => {
    state.answers.Kia = found({ vehicles: [car("1")] });
    openWindow();
    search("Kia");
    type("Kia R");
    const plain = () => text()!.replace(/[\u2068\u2069]/g, "");
    for (const wait of [0, 400]) {
      pass(wait);
      expect(links()).toHaveLength(1);
      expect(plain()).toContain("Searching for “Kia R”… Below is what we found earlier for “Kia”.");
      expect(screen.getByRole("dialog").querySelector("[aria-busy=true]")!.contains(links()[0])).toBe(true);
      expect(said()).toBe("");
    }
    push(() => (state.answers["Kia R"] = found()));
    expect(plain()).toContain("We found nothing for “Kia R”");
    expect(plain()).not.toContain("Below is what");
    expect(opens()).not.toContain("/org1/vehicles/1");
    type("Kia");
    pass(400);
    expect(opens()).toEqual(["/org1/vehicles/1"]);
  });

  test.each([
    ["results", () => found({ vehicles: [car("1")] })],
    ["nothing", () => found()],
    ["a failure", () => new Error("down")],
  ])("going back to a word that gave %s asks again and does not call the earlier answer the current one", (_, earlier) => {
    state.answers.Kia = earlier();
    openWindow();
    search("Kia");
    expect(said()).not.toBe("");
    delete state.answers.Kia;
    search("Kia R");
    type("Kia");
    for (const wait of [0, 400]) {
      pass(wait);
      expect(text()).toMatch(/Searching for/);
      expect(said()).toBe("");
      expect(text()).not.toMatch(/nothing|could not/);
    }
    push(() => (state.answers.Kia = found({ vehicles: [car("2")] })));
    expect(opens()).toEqual(["/org1/vehicles/2"]);
    expect(said()).toMatch(/1 result/);
  });

  test.each([
    ["finds a car", () => found({ vehicles: [car("1")] })],
    ["still finds nothing", null],
  ])("an answer from before a new permission is never said to cover it, when the search %s", (_, now) => {
    state.answers["12"] = found();
    openWindow(["view:sales"]);
    search("12");
    expect(text()).toContain("the deal number");
    expect(text()).not.toContain("the car's make");
    const drawn: string[] = [];
    const seen = new MutationObserver(() => undefined);
    seen.observe(screen.getByRole("dialog"), { subtree: true, childList: true, characterData: true, characterDataOldValue: true });
    push(() => {
      state.membership = { isSystemOwnerRole: false, permissions: ["view:sales", "view:vehicles"] };
      if (now) state.answers["12"] = now();
    });
    for (const { oldValue, removedNodes } of seen.takeRecords()) {
      drawn.push(oldValue ?? "", ...[...removedNodes].map((node) => node.textContent ?? ""));
    }
    seen.disconnect();
    // What was drawn and then taken away again, also between two renders.
    expect(drawn.join("\n")).not.toContain("the car's make");
    if (now) expect(opens()).toEqual(["/org1/vehicles/1"]);
    else expect(text()).toContain("the car's make");
  });

  test("the first search says that it is searching, not that nothing was found", () => {
    openWindow();
    search("Kia");
    expect(text()).toMatch(/Searching for/);
    expect(text()).not.toMatch(/nothing/);
    expect(said()).toBe("");
  });

  test("Enter in the box searches at once and opens nothing", () => {
    state.answers.Kia = found({ vehicles: [car("1")] });
    openWindow();
    type(" Kia ");
    fireEvent.submit(box().form!);
    pass(0);
    expect(state.asked[0]).toEqual({ orgId: "org1", query: "Kia" });
    expect(links()).toHaveLength(1);
  });

  test("clearing the box takes the results away and shows again what can be found", () => {
    state.answers.Kia = found({ vehicles: [car("1")] });
    openWindow();
    search("Kia");
    search("");
    expect(links()).toEqual([]);
    expect(text()).toContain("By its make");
  });
});

describe("too little to search with", () => {
  test.each([
    ["one letter", EVERYTHING, "K", "Type at least two characters"],
    ["one digit for someone who may not see deals", ["view:vehicles"], "7", "Type at least two characters"],
    ["a name for someone who may only see deals", ["view:sales"], "Kia", "Type a deal number, such as D-000012"],
  ])("%s asks for more and does not say that nothing was found", (_, permissions, words, hint) => {
    openWindow(permissions);
    search(words);
    expect(said()?.replace(/[\u2068\u2069]/g, "")).toBe(hint);
    expect(text()).not.toMatch(/nothing/);
    expect(state.asked).toEqual([]);
  });
});

describe("nothing found", () => {
  const nothing = (permissions: string[], words: string) => {
    state.answers[words] = found();
    openWindow(permissions);
    search(words);
    return text()!.replace(/[\u2068\u2069]/g, "");
  };

  test("it says where it looked, not that the car or person does not exist, and where a model or phone can be searched", () => {
    const shown = nothing(EVERYTHING, "12");
    expect(said()?.replace(/[\u2068\u2069]/g, "")).toBe("We found nothing for “12”");
    expect(shown).toContain(
      "We only looked at the car's make, the start of the VIN, the customer's first and last name, and the deal number, so it may still be in the system.",
    );
    expect(link(/model\? Search on the cars page/).getAttribute("href")).toBe("/org1/vehicles");
    expect(link(/phone number\? Search on the customers page/).getAttribute("href")).toBe("/org1/customers");
  });

  test("a name is not looked for among deal numbers", () => {
    expect(nothing(EVERYTHING, "Kia")).not.toContain("deal number");
  });

  test("one digit was looked for among deals only", () => {
    const shown = nothing(EVERYTHING, "7");
    expect(shown).toContain("We only looked at the deal number, so");
    expect(shown).toContain("For anything but a deal number, type at least two characters.");
    expect(links()).toEqual([]);
  });

  test("a kind the person may not see is not named", () => {
    expect(nothing(["view:vehicles"], "Kia")).not.toMatch(/customer|deal/i);
    expect(links()).toHaveLength(1);
  });
});

describe("a search that failed", () => {
  test("it says so, keeps what was typed and tries again; the page stands", () => {
    state.answers.Kia = new Error("Server Error: secret table");
    openWindow();
    search("Kia");
    expect(said()).toBe("We could not search just now");
    expect(text()).not.toMatch(/secret|nothing for/);
    expect(box().value).toBe("Kia");
    expect(screen.getByText("on the page")).toBeTruthy();
    state.answers.Kia = found({ vehicles: [car("1")] });
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Try again" }));
    pass(1);
    expect(links()).toHaveLength(1);
    expect(document.activeElement).toBe(box());
  });

  test("another word after a failure is a fresh search", () => {
    state.answers.Kia = new Error("down");
    state.answers.Rio = found({ customers: [customer("1")] });
    openWindow();
    search("Kia");
    search("Rio");
    expect(text()).not.toMatch(/could not/);
    expect(links()).toHaveLength(1);
  });
});

test("nothing inside the window has a scroller of its own", () => {
  state.answers.Kia = found({ vehicles: [car("1")] });
  openWindow();
  search("Kia");
  const classes = Array.from(screen.getByRole("dialog").querySelectorAll("*"), (part) => part.getAttribute("class") ?? "");
  expect(classes.concat(screen.getByRole("dialog").className).filter((names) => /overflow-(?:[xy]-)?(?:auto|scroll)/.test(names))).toEqual([]);
});

test("in Arabic the window reads from the right and the numbers keep their own direction", () => {
  state.locale = "ar";
  state.answers["12"] = found({ deals: [{ kind: "sale", id: "s1", dealNumber: 12 }], vehicles: [car("1", { status: "SOURCING" })] });
  openWindow();
  expect(screen.getByRole("dialog", { name: "شو بدك تلاقي؟" }).dir).toBe("rtl");
  expect(box().getAttribute("aria-label")).toBe("ابحث عن سيارة أو عميل أو صفقة");
  search("12");
  expect(said()?.replace(/[\u2068\u2069]/g, "")).toBe("نتيجتين على «12». ممكن يكون في غيرهم");
  expect(screen.getByText("D-000012").tagName).toBe("BDI");
  expect(text()).toContain("على الطريق · رقم الشاصي \u2068KNADE22100000001\u2069");
});
