/**
 * SCRUM-1207: what the showroom spent and what is not paid yet, through the page's real address with the reads answered
 * here. The rules are in docs/adr/2026-12-28-scrum1207-expenses.md.
 */
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import {
  ACCOUNTANT, ADS, expense, MANAGER, many, NOW, POWER, RENT, ROWS, SENIOR, server, usualDay, without,
} from "./__fixtures__/expensesServer";
import { afterPages, button, facts, main, names, openPage, openRow, press, rowOf, settled, waiting, words } from "./__fixtures__/openExpenses";

vi.mock("convex/react", async () => (await import("./__fixtures__/expensesServer")).convexReact());
vi.mock("next/navigation", async () => {
  const { server: address } = await import("./__fixtures__/expensesServer");
  return {
    useParams: () => ({ orgId: "org-a" }),
    usePathname: () => "/org-a/expenses",
    useSearchParams: () => new URLSearchParams(address.search),
    useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
    notFound: vi.fn(),
  };
});

const link = (name: string | RegExp, place: HTMLElement = main()) => within(place).queryByRole("link", { name })?.getAttribute("href");
const search = (typed: string) => fireEvent.change(screen.getByRole("searchbox"), { target: { value: typed } });
const choose = (list: string, value: string) => fireEvent.change(screen.getByRole("combobox", { name: list }), { target: { value } });
/** Every sentence that promises there is nothing more to know. */
const CALM = /everything recorded is paid|everything in this list is paid|no expenses recorded|no expense that you can see|no expense fits this\./i;
const scrolledTo = vi.fn<(row: string) => void>();

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolledTo(this.id);
  };
});
beforeEach(() => {
  usualDay();
  scrolledTo.mockClear();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  // jsdom has no CSS.escape; every browser the page supports does.
  vi.stubGlobal("CSS", { escape: (text: string) => text });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("what waits", () => {
  test("what is not paid yet comes first, the oldest on top", async () => {
    openPage();
    await settled();
    expect(words(document.getElementById("spend-waiting"))).toBe("2 expenses are not paid yet");
    const rows = within(waiting()!).getAllByRole("listitem").map(words);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatch(/^Tow truck ?from 28 November · 2021 Kia Sportage ?45 JOD ?Pay it/);
    expect(rows[1]).toMatch(/^Electricity ?from 5 December · For the showroom ?95\.500 JOD ?Pay it/);
    expect(waiting()!.compareDocumentPosition(screen.getByRole("heading", { name: "All expenses" }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  test("more than five wait in the list, one press away", async () => {
    server.pages = [many(7, () => ({ status: "PENDING" as const })).concat(RENT)];
    openPage();
    await settled();
    expect(within(waiting()!).getAllByRole("listitem")).toHaveLength(5);
    search("rent");
    press(waiting()!, "Show all that are not paid");
    expect(names()).toEqual(["Expense 0", "Expense 1", "Expense 2", "Expense 3", "Expense 4", "Expense 5", "Expense 6"]);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "All expenses" }));
  });

  test("everything paid is one calm line", async () => {
    server.pages = [[RENT, ADS]];
    openPage();
    await settled();
    expect(waiting()).toBeNull();
    expect(words(main())).toContain("Everything recorded is paid.");
  });
});

describe("the list", () => {
  test("the newest expense comes first, under its month", async () => {
    server.pages = [[...ROWS, expense("old", { title: "Old repair", date: Date.UTC(2025, 5, 3) })]];
    openPage();
    await settled();
    expect(names()).toEqual(["Website for a year", "Electricity", "Tow truck", "Brake pads", "Showroom rent", "Old repair"]);
    const months = screen.getAllByRole("heading", { level: 3 }).map((heading) => [words(heading), heading.parentElement!.querySelectorAll("li").length]);
    expect(months).toEqual([["December 2026", 2], ["November 2026", 3], ["June 2025", 1]]);
    expect(words(rowOf("Brake pads").querySelector("summary"))).toBe("Brake pads 20 November · Repair · 2021 Kia Sportage Paid 316.854 JOD");
    // The day has its year when it is not this one.
    expect(words(rowOf("Old repair").querySelector("summary"))).toContain("3 June 2025");
  });

  test("the order can be oldest or largest first", async () => {
    openPage();
    await settled();
    choose("Order", "oldest");
    expect(names()).toEqual(["Showroom rent", "Brake pads", "Tow truck", "Electricity", "Website for a year"]);
    choose("Order", "largest");
    expect(names()).toEqual(["Website for a year", "Showroom rent", "Brake pads", "Electricity", "Tow truck"]);
    expect(screen.queryAllByRole("heading", { level: 3 })).toHaveLength(0);
  });

  test("search and the filters narrow the list, and an empty answer says so", async () => {
    openPage();
    await settled();
    for (const [typed, found] of [
      ["brake", ["Brake pads"]],
      ["KIA sport", ["Tow truck", "Brake pads"]],
      ["7012345", ["Tow truck", "Brake pads"]],
      ["transport", ["Tow truck"]],
      ["power comp", ["Electricity"]],
    ] as const) {
      search(typed);
      expect(names(), typed).toEqual(found);
    }
    search("nothing like it");
    expect(words(main())).toContain("No expense fits this.");
    press(main(), "Show all expenses");
    expect(names()).toHaveLength(5);

    press(main(), "For a car");
    expect(names()).toEqual(["Tow truck", "Brake pads"]);
    expect(button("For a car")!.getAttribute("aria-pressed")).toBe("true");
    press(main(), "For the showroom");
    expect(names()).toEqual(["Website for a year", "Electricity", "Showroom rent"]);
    press(main(), "Not paid yet");
    expect(names()).toEqual(["Electricity", "Tow truck"]);
    expect(screen.getByText("2 expenses", { selector: "[role=status]" })).toBeTruthy();
    press(main(), "All");
    choose("Kind", "RENT");
    expect(names()).toEqual(["Showroom rent"]);
  });

  test("an opened expense says what the server knows", async () => {
    server.pages = [[...ROWS, expense("shared", { title: "Import papers", status: "PENDING", costBearer: "SUPPLIER", vehicleId: "car-9" as never, vehicleSummary: "2023 Toyota Camry - JTNB11HK1P3000009" })]];
    openPage();
    await settled();
    expect(facts(openRow("Brake pads"))).toEqual({
      "Paid to": "Al-Aman garage",
      "Paid from": "Cash box",
      "Who paid": "Sami",
      "For a car": "2021 Kia Sportage - KNAPB81ABM7012345",
      "Tax included in it": "43.704 JOD",
      Note: "Front wheels only",
    });
    // What was never written is said to be so, and an expense that waits has no way it was paid.
    expect(facts(openRow("Electricity"))).toEqual({ "To be paid to": "Power company" });
    expect(facts(openRow("Website for a year"))).toMatchObject({ "Paid to": "Not written", "Who paid": "Not written" });
    expect(facts(openRow("Website for a year")).Covers).toMatch(/^12 months/);
    expect(facts(openRow("Import papers"))["Who bears it"]).toBe("The car's supplier. We get it back from them.");
  });

  test("a long list comes fifty at a time", async () => {
    server.pages = [many(120)];
    openPage();
    await settled();
    const newest = (count: number) => Array.from({ length: count }, (_, index) => `Expense ${119 - index}`);
    expect(names()).toEqual(newest(50));
    expect(screen.getByText("120 expenses")).toBeTruthy();
    press(main(), "Show more");
    expect(names()).toEqual(newest(100));
    press(main(), "Show more");
    expect(names()).toEqual(newest(120));
    expect(button("Show more")).toBeNull();
  });
});

describe("what was read", () => {
  test("a list read in part says at least, and is never calm", async () => {
    server.pages = Array.from({ length: 12 }, (_, page) => many(2, () => ({ title: `Page ${page + 1}` })));
    openPage();
    await settled();
    // Five pages are read without being asked, a hundred at a time.
    expect(server.asked).toEqual([{ args: { orgId: "org-a" }, first: 100 }]);
    expect(server.more.mock.calls).toEqual([[100], [100], [100], [100]]);
    expect(words(main())).toContain("There are many expenses, and the newest ones are not read yet.");
    expect(words(main())).toContain("Nothing unpaid in what we read so far");
    expect(screen.getByText("At least 10 expenses")).toBeTruthy();
    search("nothing like it");
    expect(words(main())).toContain("No expense fits this in what we read so far.");
    expect(words(main())).not.toMatch(CALM);
    search("");

    press(main(), "Read more");
    expect(await afterPages(() => screen.getByText("At least 20 expenses"))).toBeTruthy();
    press(main(), "Read more");
    expect(await afterPages(() => screen.getByText("24 expenses"))).toBeTruthy();
    expect(button("Read more")).toBeNull();
    expect(words(main())).toContain("Everything recorded is paid.");
  });

  test("unpaid expenses in a list read in part are at least that many", async () => {
    server.pages = [...Array.from({ length: 5 }, () => [RENT]), ...Array.from({ length: 5 }, () => [ADS])];
    server.pages[0] = [POWER];
    openPage();
    await settled();
    expect(words(document.getElementById("spend-waiting"))).toBe("At least 1 not paid yet");
  });

  test("a list still loading is not said to be empty", async () => {
    server.pages = undefined;
    const page = openPage();
    expect(screen.getByText("Reading the expenses")).toBeTruthy();
    expect(words(main())).not.toMatch(CALM);
    expect(names()).toEqual([]);

    // Neither is one whose first page holds nothing and whose second is on its way.
    server.stuckAt = 2;
    page.changed(() => (server.pages = [[], [POWER]]));
    expect(screen.getByText("Reading the expenses")).toBeTruthy();
    expect(words(main())).not.toMatch(CALM);
  });

  test("a list that starts over is loading again, not empty", async () => {
    const page = openPage();
    await settled();
    page.changed(() => (server.pages = undefined));
    expect(screen.getByText("Reading the expenses")).toBeTruthy();
    expect(words(main())).not.toMatch(CALM);
    page.changed(() => (server.pages = [ROWS]));
    await settled();
    expect(names()).toHaveLength(5);
  });

  test("a list that failed says so", async () => {
    server.pages = new Error("lost");
    openPage();
    expect(words(await screen.findByRole("alert"))).toContain("We could not load the expenses.");
    expect(words(main())).not.toMatch(CALM);
    // The rest of the page stands, and another try reads again.
    expect(button("Record an expense")).toBeTruthy();
    server.pages = [ROWS];
    press(main(), "Try again");
    await settled();
    expect(names()).toHaveLength(5);
  });

  test("no expense at all is said to whoever can record one, and to whoever cannot", async () => {
    server.pages = [[]];
    openPage();
    expect(await screen.findByRole("heading", { name: "No expenses recorded" })).toBeTruthy();
    expect(words(main())).toContain("Write down the rent, the repairs and the ads");
    expect(screen.queryByRole("searchbox")).toBeNull();
    cleanup();
    server.permissions = without(SENIOR, "create:expenses");
    openPage();
    expect(await screen.findByText("They show here once somebody records them.")).toBeTruthy();
  });
});

describe("an address that names an expense", () => {
  test("an expense named in the address is shown, marked and opened", async () => {
    server.search = "highlightId=many-3";
    server.pages = [many(120)];
    openPage();
    await settled();
    // It is the 117th from the top, and is on the page without "Show more".
    const row = document.getElementById("row-many-3")!;
    expect(row.getAttribute("aria-current")).toBe("true");
    expect(row.querySelector("details")!.open).toBe(true);
    await waitFor(() => expect(scrolledTo).toHaveBeenCalledWith("row-many-3"));
  });

  test("it is found past what is read without being asked, and a filter does not hide it", async () => {
    server.pages = Array.from({ length: 8 }, (_, page) => [expense(`page-${page + 1}`, { title: `Page ${page + 1}` })]);
    const page = openPage();
    await settled();
    search("Page 1");
    expect(names()).toEqual(["Page 1"]);
    page.changed(() => (server.search = "highlightId=page-7"));
    await afterPages(() => expect(document.getElementById("row-page-7")?.getAttribute("aria-current")).toBe("true"));
    expect(screen.getByRole<HTMLInputElement>("searchbox").value).toBe("");
  });

  test("one that is not in the whole list is said to be missing, and only then", async () => {
    server.search = "highlightId=deleted-one";
    server.pages = Array.from({ length: 7 }, () => [RENT]);
    server.stuckAt = 6;
    const page = openPage();
    await settled();
    expect(words(main())).not.toContain("The expense you came for");
    page.changed(() => (server.stuckAt = null));
    const missing = "The expense you came for is not in this list. It may have been deleted.";
    expect(await afterPages(() => screen.getByText(missing))).toBeTruthy();
  });

  test("it is also said when no expense is left", async () => {
    server.search = "highlightId=deleted-one";
    server.pages = [[]];
    openPage();
    expect(await screen.findByRole("heading", { name: "No expenses recorded" })).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("The expense you came for is not in this list. It may have been deleted.");
  });
});

describe("who sees what", () => {
  test("each button needs its own permission", async () => {
    const seen = async (permissions: readonly string[]) => {
      cleanup();
      server.permissions = [...permissions];
      openPage();
      await settled();
      const row = openRow("Electricity");
      return {
        record: Boolean(button("Record an expense")),
        waitingPay: within(waiting()!).queryAllByRole("button", { name: /^Pay it/ }).length,
        others: words(waiting()).includes("The manager or the accountant pays them."),
        pay: Boolean(button("Pay it", row)),
        edit: Boolean(button("Edit", row)),
        remove: Boolean(button("Delete", row)),
      };
    };
    const all = { record: true, waitingPay: 2, others: false, pay: true, edit: true, remove: true };
    expect(await seen(SENIOR)).toEqual(all);
    expect(await seen(MANAGER)).toEqual(all);
    expect(await seen(ACCOUNTANT)).toEqual({ ...all, remove: false });
    expect(await seen(without(SENIOR, "create:expenses"))).toEqual({ ...all, record: false });
    expect(await seen(without(SENIOR, "edit:expenses"))).toEqual({ ...all, waitingPay: 0, others: true, pay: false, edit: false });
    // An expense that is paid is not paid again.
    expect(button("Pay it", openRow("Showroom rent"))).toBeNull();
  });

  test("without the cost permission the page says that car expenses are not in the list", async () => {
    const NOTE = "Expenses for cars are not in this list. The manager and the accountant can see them.";
    openPage();
    await settled();
    expect(words(main())).not.toContain(NOTE);
    cleanup();

    // The server leaves them out. A row that it sent before the permission was withdrawn is not shown either.
    server.permissions = without(SENIOR, "view:cost_price");
    openPage();
    await settled();
    expect(words(main())).toContain(NOTE);
    expect(names()).toEqual(["Website for a year", "Electricity", "Showroom rent"]);
    expect(button("For a car")).toBeNull();
    cleanup();

    server.pages = [[RENT]];
    openPage();
    await settled();
    expect(words(main())).toContain("Everything in this list is paid.");
    cleanup();

    server.pages = [[]];
    openPage();
    expect(await screen.findByRole("heading", { name: "No expense that you can see" })).toBeTruthy();
  });

  test("salaries and spread costs lead to their own pages", async () => {
    server.permissions = [...SENIOR, "view:payroll", "view:finance"];
    openPage();
    await settled();
    expect(link("Open salaries")).toBe("/org-a/payroll");
    expect(link("See how it is spread", openRow("Website for a year"))).toBe("/org-a/accounting/prepaid");
    cleanup();
    server.permissions = without(SENIOR, "view:payroll", "view:finance");
    openPage();
    await settled();
    expect(link("Open salaries")).toBeUndefined();
    expect(link("See how it is spread", openRow("Website for a year"))).toBeUndefined();
  });

  test("nothing is read for someone who may not see expenses", async () => {
    server.permissions = without(SENIOR, "view:expenses");
    openPage();
    expect(server.asked).toEqual([]);
    expect(names()).toEqual([]);
  });
});

test("nothing is added up: no figure on the page that is not an expense", async () => {
  openPage();
  await settled();
  const figures = new Set([...words(main()).matchAll(/[\d,.]+ JOD/g)].map(([figure]) => figure));
  expect([...figures].sort()).toEqual(["1,200 JOD", "316.854 JOD", "45 JOD", "800 JOD", "95.500 JOD"]);
});
