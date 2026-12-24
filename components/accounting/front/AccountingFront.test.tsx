/**
 * SCRUM-1207: the accounting front page, through its real route, with the reads answered here.
 * The rules are in docs/adr/2026-12-24-scrum1207-accounting-front-page.md.
 */
import { act, cleanup, fireEvent,render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import AccountingPage from "@/app/(dashboard)/[orgId]/accounting/page";
import { LanguageProvider } from "@/components/providers/LanguageProvider";
import { OrgProvider } from "@/components/providers/OrgProvider";
import { DEFAULT_ROLE_TEMPLATES } from "@/convex/utils/permissions";
import { bank, busyDay, collected, firstDay, owing, pendingEntry, quietDay, setup, type Answers } from "./__fixtures__/books";

const state = vi.hoisted(() => ({
  answers: {} as Record<string, unknown>,
  asked: new Set<string>(),
  /** Every time the server was asked about. */
  askedAt: new Set<number>(),
  permissions: [] as string[],
}));

vi.mock("convex/react", async () => {
  const { getFunctionName } = await import("convex/server");
  return {
    useConvexAuth: () => ({ isAuthenticated: true }),
    useQuery: (ref: never, args: unknown) => {
      if (args === "skip") return undefined;
      const name = getFunctionName(ref);
      if (name === "organizations:listMine") return [{ _id: "org-a", name: "Dealer" }];
      if (name === "memberships:getMyMembership") return { isSystemOwnerRole: false, permissions: state.permissions };
      if (!(name in state.answers)) return null;
      if (state.answers[name] instanceof Error) throw state.answers[name];
      return state.answers[name];
    },
    useQueries: (asked: Record<string, { query: never; args: { asOf?: number } }>) =>
      Object.fromEntries(
        Object.entries(asked).map(([key, { query, args }]) => {
          const name = getFunctionName(query);
          state.asked.add(name);
          if (args.asOf !== undefined) state.askedAt.add(args.asOf);
          return [key, state.answers[name]];
        }),
      ),
    useMutation: () => vi.fn(),
  };
});
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  redirect: vi.fn(),
}));

const roleOf = (name: string) => [...DEFAULT_ROLE_TEMPLATES.find((role) => role.name === name)!.permissions];
const READS = Object.keys(quietDay());

async function open(answers: Answers, permissions = roleOf("ACCOUNTANT")) {
  state.answers = answers;
  state.permissions = permissions;
  const page = await AccountingPage({
    params: Promise.resolve({ orgId: "org-a" }),
    searchParams: Promise.resolve({}),
  });
  return render(
    <OrgProvider>
      <LanguageProvider>{page}</LanguageProvider>
    </OrgProvider>,
  );
}

/** An amount and its currency are held together by a space that does not break. */
const words = (element: Element | null) => element?.textContent?.replace(/\u00a0/g, " ");
const line = (name: string) => screen.getByText(name, { selector: "[data-figure] *" }).closest("[data-figure]")!;
const bar = (name: string) => words(line(name));
const drawn = (name: string) => line(name).querySelector<HTMLElement>("[data-bar]");
const headline = () => words(screen.getByRole("heading", { level: 2, name: /owe|accounts|day one/i }));
const CALM = "Nothing is needed from you now";

beforeEach(() => {
  state.asked.clear();
  state.askedAt.clear();
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("what the figures say", () => {
  test("a whole day: what is owed, what is in the banks, and the calm line", async () => {
    await open(quietDay());
    expect(headline()).toBe("Customers owe us 25,800 JOD. Finance companies owe us 11,100 JOD.");
    expect(bar("In the banks")).toContain("9,104.524 JOD");
    expect(screen.getByText(CALM)).toBeTruthy();
    expect(screen.queryByText("Also waiting")).toBeNull();
  });

  test("a customer total that was read in part says at least, wherever it is said", async () => {
    const part = owing({ complete: false, late: 1_850 });
    await open({ ...quietDay(), "customerFacts:totals": { currency: "JOD", customers: 40, owing: part } });
    expect(headline()).toContain("Customers owe us at least 25,800 JOD.");
    expect(bar("Customers owe us")).toContain("at least 25,800 JOD");
    expect(words(screen.getByText(/Customers are late with at least/))).toContain("at least 1,850 JOD");
    const door = screen.getByRole("link", { name: /^Money customers owe us/ });
    expect(words(door)).toContain("at least 25,800 JOD, of which at least 1,850 JOD is late");
    expect(screen.queryByText(CALM)).toBeNull();
  });

  test("the late part of a total read in part says at least in Arabic too, and a whole one does not", async () => {
    vi.stubGlobal("localStorage", { getItem: () => "ar", setItem: vi.fn() });
    const door = () => words(document.querySelector('[data-door][href$="/accounting/dues"]'));
    const late = (complete: boolean): Answers => ({
      ...quietDay(),
      "customerFacts:totals": { currency: "JOD", customers: 40, owing: owing({ complete, late: 1_850 }) },
    });
    await open(late(false));
    expect(door()).toContain("25,800 د.أ على الأقل، منها 1,850 د.أ على الأقل متأخرة");
    cleanup();
    await open(late(true));
    expect(door()).toContain("25,800 د.أ، منها 1,850 د.أ متأخرة");
  });

  test("a part of nothing is not a figure", async () => {
    const part = owing({ amount: 0, complete: false });
    await open({ ...quietDay(), "customerFacts:totals": { currency: "JOD", customers: 40, owing: part } });
    expect(headline()).toContain("We could not work out what customers owe.");
    expect(bar("Customers owe us")).not.toMatch(/\d/);
  });

  test.each(["UNATTRIBUTED_GL_ACTIVITY", "BALANCE_HISTORY_INCOMPLETE"])(
    "one bank that is %s means no bank total",
    async (status) => {
      const unsure = bank({ bankAccountId: "bank-b", status, balanceMinor: null });
      await open({ ...quietDay(), "bankAccounts:listBookBalances": [bank(), unsure] });
      expect(bar("In the banks")).toContain("The balance is not certain yet");
      expect(bar("In the banks")).not.toMatch(/\d/);
      expect(drawn("In the banks")).toBeNull();
      expect(screen.queryByText(CALM)).toBeNull();
    },
  );

  test("a deleted account that still holds money is counted in the bank total", async () => {
    const gone = bank({ bankAccountId: "bank-b", isDeleted: true, balanceMinor: 900_000 });
    await open({ ...quietDay(), "bankAccounts:listBookBalances": [bank(), gone] });
    expect(bar("In the banks")).toContain("7,000.500 JOD");
  });

  test("a deleted account that cannot be verified means no bank total", async () => {
    const gone = bank({ bankAccountId: "bank-b", isDeleted: true, status: "BALANCE_HISTORY_INCOMPLETE", balanceMinor: null });
    await open({ ...quietDay(), "bankAccounts:listBookBalances": [bank(), gone] });
    expect(bar("In the banks")).toContain("The balance is not certain yet");
    expect(bar("In the banks")).not.toMatch(/\d/);
  });

  test("two currencies are never added, and never share a scale", async () => {
    await open({
      ...quietDay(),
      "bankAccounts:listBookBalances": [bank(), bank({ bankAccountId: "bank-b", currency: "USD", balanceMinor: 500_000 })],
      "claims:financeCompanyReceivableTotals": {
        count: 2,
        byCurrency: {
          JOD: { scale: 3, count: 1, originalMinor: 11_100_000, outstandingMinor: 11_100_000 },
          USD: { scale: 2, count: 1, originalMinor: 250_000, outstandingMinor: 250_000 },
        },
        byStatus: {},
      },
    });
    expect(headline()).toContain("Finance companies owe us 11,100 JOD and 2,500 USD.");
    const lines = [...document.querySelectorAll("[data-figure]")].map((one) => [
      words(one),
      one.querySelector<HTMLElement>("[data-bar]")?.style.width,
    ]);
    expect(lines).toEqual([
      ["Customers owe us25,800 JOD", "100%"],
      ["Finance companies owe us11,100 JOD", `${(11_100 / 25_800) * 100}%`],
      ["Finance companies owe us2,500 USD", "50%"],
      ["In the banks6,100.500 JOD", `${(6_100.5 / 25_800) * 100}%`],
      ["In the banks5,000 USD", "100%"],
    ]);
  });

  test("a bank total under zero keeps its sign and has no bar", async () => {
    await open({ ...quietDay(), "bankAccounts:listBookBalances": [bank({ balanceMinor: -320_250 })] });
    expect(bar("In the banks")).toContain("-320.250 JOD");
    expect(drawn("In the banks")).toBeNull();
  });

  test("someone who may not see customers gets no customer figure, no gap for it, and no read of it", async () => {
    await open(quietDay(), ["view:finance"]);
    expect(state.asked.has("customerFacts:totals")).toBe(false);
    expect(headline()).toBe("Finance companies owe us 11,100 JOD.");
    expect(document.querySelectorAll("[data-figure]")).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/25,800|Customers owe us|what customers owe/);
  });
});

describe("a read that did not answer", () => {
  const without = (name: string, answer: unknown): Answers => ({ ...quietDay(), [name]: answer });

  /** What each of these two says when it did answer, and found nothing. */
  const GOOD_NEWS: Record<string, string> = {
    "collections:summary": "None is dated within a week",
    "accountingSetup:status": "All the basic accounts are ready",
  };

  test.each(READS)("%s, still pending, is never calm and never zero", async (name) => {
    await open(without(name, undefined));
    expect(screen.queryByText(CALM)).toBeNull();
    expect(words(document.body)).not.toMatch(/\b0 JOD|Nothing|No customer|No finance company/);
    if (GOOD_NEWS[name]) expect(words(document.body)).not.toContain(GOOD_NEWS[name]);
  });

  test.each(READS)("%s, failed or refused, is said, is never calm and never zero, and is asked again", async (name) => {
    await open(without(name, new Error("Forbidden")));
    expect(screen.queryByText(CALM)).toBeNull();
    expect(screen.getByText(/^Could not check: /)).toBeTruthy();
    expect(words(document.body)).not.toMatch(/\b0 JOD|Nothing|No customer|No finance company|Forbidden/);
    if (GOOD_NEWS[name]) expect(words(document.body)).not.toContain(GOOD_NEWS[name]);
    // The rest of the page stands.
    expect(document.querySelectorAll("[data-figure]")).toHaveLength(3);

    state.answers = quietDay();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByText(CALM)).toBeTruthy());
  });

  test.each<[string, Answers]>([
    ["requests cut", { "approvalFeed:waitingCount": { count: 0, more: true, unread: false } }],
    ["requests unread", { "approvalFeed:waitingCount": { count: 0, more: false, unread: true } }],
    ["cheques", { "collections:summary": collected({ incomplete: { receivables: false, collectedToday: false, upcomingCheques: true } }) }],
    ["entries that failed", { "accountingSetup:listFailedEvents": { page: [], isDone: false, continueCursor: "a" } }],
  ])("%s, cut with nothing found, is not calm", async (_, cut) => {
    await open({ ...quietDay(), ...cut });
    expect(screen.queryByText(CALM)).toBeNull();
    expect(screen.getByText(/^Could not check: /)).toBeTruthy();
  });

  test("someone who may not manage finance is not asked about failed entries", async () => {
    await open(quietDay(), ["view:finance", "view:customers"]);
    expect(state.asked.has("accountingSetup:listFailedEvents")).toBe(false);
    expect(screen.getByText(CALM)).toBeTruthy();
  });
});

describe("whose turn it is", () => {
  test("requests waiting for this person come before everything else, with the page's one main button", async () => {
    await open(busyDay());
    const panel = screen.getByRole("region", { name: /Customers owe us/ });
    expect(panel.firstElementChild!.textContent).toBe("3 requests are waiting for your decision");
    const review = within(panel).getByRole("link", { name: "Review the requests" });
    expect(review.getAttribute("href")).toBe("/org-a/approvals");
    const main = [...document.querySelectorAll("a, button")].filter((one) => one.className.includes("bg-(--show-button)"));
    expect(main).toEqual([review]);
  });

  test("a count that was cut says or more", async () => {
    await open({ ...quietDay(), "approvalFeed:waitingCount": { count: 100, more: true, unread: false } });
    expect(screen.getByText("100 or more requests are waiting for your decision")).toBeTruthy();
  });

  test("a cheque count read in part says or more, in the row and on the door", async () => {
    const part = collected({ upcomingChequeCount: 4, incomplete: { receivables: false, collectedToday: false, upcomingCheques: true } });
    await open({ ...quietDay(), "collections:summary": part });
    const row = within(screen.getByRole("region", { name: "Also waiting" })).getByRole("listitem");
    expect(words(row.querySelector("p"))).toBe("4 or more cheques are dated within a week");
    const door = words(document.querySelector('[data-door][href$="/accounting/cheques"]'));
    expect(door).toContain("4 or more cheques are dated within a week");
    expect(words(document.body)).not.toContain("4 cheques");
  });

  test("what is waiting is in plain words, each with a way to it", async () => {
    await open(busyDay());
    const rows = within(screen.getByRole("region", { name: "Also waiting" })).getAllByRole("listitem");
    expect(rows.map((row) => [words(row.querySelector("p")),row.querySelector("a")!.getAttribute("href")])).toEqual([
      ["1 entry did not reach the books", "/org-a/accounting/close"],
      ["Customers are late with 1,850 JOD", "/org-a/accounting/dues"],
      ["4 cheques are dated within a week", "/org-a/accounting/cheques"],
      ["10 or more entries are waiting to enter the books", "/org-a/accounting/close"],
    ]);
    expect(document.body.textContent).not.toMatch(/SALE_COMPLETED|sale-\d|pending-\d|CASH_ON_HAND/);
  });

  describe("entries that failed, some of them retired for good", () => {
    const failed = (retryable: readonly boolean[], isDone: boolean): Answers => ({
      ...quietDay(),
      "accountingSetup:listFailedEvents": {
        page: retryable.map((able, id) => ({ ...pendingEntry(id), status: "FAILED", retryable: able })),
        isDone,
        continueCursor: "a",
      },
    });

    test("only the ones someone can still do something about are counted", async () => {
      await open(failed([false, true, false, true], true));
      expect(screen.getByText("2 entries did not reach the books")).toBeTruthy();
    });

    test("retired ones alone ask for nothing", async () => {
      await open(failed([false, false], true));
      expect(screen.queryByText(/did not reach the books/)).toBeNull();
      expect(screen.getByText(CALM)).toBeTruthy();
    });

    test("a first page of retired ones with more behind it could not be fully checked", async () => {
      await open(failed([false, false], false));
      expect(screen.getByText("Could not check: the entries that did not reach the books.")).toBeTruthy();
      expect(screen.queryByText(CALM)).toBeNull();
    });
  });

  test("accounts that are not ready and a day with no open month are said, without account keys", async () => {
    const broken = setup({ systemAccountsValid: false, missingSystemAccountKeys: ["CASH_ON_HAND"], currentOpenPeriod: null });
    await open({ ...quietDay(), "accountingSetup:status": broken });
    const rows = within(screen.getByRole("region", { name: "Also waiting" })).getAllByRole("listitem");
    expect(rows.map((row) => row.querySelector("a")!.getAttribute("href"))).toEqual([
      "/org-a/accounting/setup",
      "/org-a/accounting/close",
    ]);
    expect(document.body.textContent).not.toContain("CASH_ON_HAND");
    expect(screen.queryByText(CALM)).toBeNull();
  });

  test("someone who may only look is told so, and is offered nothing to do", async () => {
    const pending = setup({ currentOpenPeriod: null, pendingEvents: [pendingEntry(1)] });
    await open({ ...quietDay(), "accountingSetup:status": pending }, ["view:finance", "view:customers"]);
    expect(screen.getByText(/^You can look only/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Open the month" })).toBeNull();
    expect(screen.getByRole("link", { name: "See the months" })).toBeTruthy();
  });
});

describe("the time the late money is asked about", () => {
  const at = (hour: number, minute: number) => Date.UTC(2026, 11, 24, hour, minute);
  const zone = { "orgSettings:get": { timezone: "Asia/Amman" } };
  const pass = (minutes: number) => act(() => vi.advanceTimersByTime(minutes * 60_000));
  const openAt = async (time: number, answers: Answers) => {
    vi.useFakeTimers();
    vi.setSystemTime(time);
    await open(answers);
  };

  test("without the dealership's time zone, a new quarter hour asks again", async () => {
    await openAt(at(18, 13), quietDay());
    pass(1);
    expect([...state.askedAt]).toEqual([at(18, 13)]);
    // Midnight in Kathmandu, which is 5 hours 45 minutes ahead of UTC.
    pass(1);
    expect([...state.askedAt]).toEqual([at(18, 13), at(18, 15)]);
  });

  test("with the time zone, only a new day at the dealership asks again", async () => {
    await openAt(at(20, 0), { ...quietDay(), ...zone });
    pass(59);
    expect([...state.askedAt]).toEqual([at(20, 0)]);
    // Midnight in Amman.
    pass(1);
    expect([...state.askedAt]).toEqual([at(20, 0), at(21, 0)]);
  });

  test("the time zone arriving does not ask again by itself", async () => {
    await openAt(at(9, 0), quietDay());
    Object.assign(state.answers, zone);
    pass(1);
    expect([...state.askedAt]).toEqual([at(9, 0)]);
  });
});

describe("a dealership with nothing in its books", () => {
  test("starts with one main button, and every door is still there", async () => {
    await open(firstDay());
    expect(headline()).toBe("Write down what you had on day one");
    expect(screen.getByRole("link", { name: "Start the opening balances" }).getAttribute("href")).toBe("/org-a/accounting/setup");
    expect(document.querySelectorAll("[data-figure]")).toHaveLength(0);
    const doors = [...document.querySelectorAll("[data-door]")].map((door) => door.getAttribute("href")!.split("/").pop());
    expect(doors.sort()).toEqual(
      ["assets", "cash", "cheques", "close", "drawer", "dues", "finance-dues", "journal", "manual", "partners", "prepaid", "setup", "statements"],
    );
  });

  test.each([
    ["failed", new Error("Forbidden")],
    ["still pending", undefined],
  ])("with the failed entries %s, it is not said to be new", async (how, answer) => {
    await open({ ...firstDay(), "accountingSetup:listFailedEvents": answer });
    expect(screen.queryByText("Write down what you had on day one")).toBeNull();
    expect(screen.queryByText(/^Could not check: /) !== null).toBe(how === "failed");
  });

  test.each<[string, Answers]>([
    ["a bank",{ "bankAccounts:listBookBalances": [bank()] }],
    ["a debt", { "customerFacts:totals": { currency: "JOD", customers: 1, owing: owing() } }],
    ["a request", { "approvalFeed:waitingCount": { count: 1, more: false, unread: false } }],
    ["a read still pending", { "claims:financeCompanyReceivableTotals": undefined }],
    [
      "a retired entry",
      { "accountingSetup:listFailedEvents": { page: [{ ...pendingEntry(1), status: "FAILED", retryable: false }], isDone: true, continueCursor: "" } },
    ],
    ["an entry waiting", { "accountingSetup:status": { ...(firstDay()["accountingSetup:status"] as object), pendingEvents: [pendingEntry(1)] } }],
  ])("%s means it is not new", async (_, recorded) => {
    await open({ ...firstDay(), ...recorded });
    expect(screen.queryByText("Write down what you had on day one")).toBeNull();
  });
});
