/**
 * SCRUM-1207: which cheque goes to the bank today, and did any come back. Through the page's real address, with the
 * reads mocked. The rules are in docs/adr/2026-12-25-scrum1207-cheques-page.md.
 */
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { december, forget, LOOKS_ONLY, NOW, server } from "../dues/__fixtures__/duesServer";
import { openPart, openRow, press, rowOf, words } from "../dues/__fixtures__/openDues";
import {
  AT_BANK, BACK, cheque, CLEARED, FAR, FINANCE, financeCheque, LATE, lists, listsAsked, NEXT, only, page, TODAY, usualCheques,
} from "./__fixtures__/chequesServer";
import { actsOn, type ChequeRow } from "./chequesView";

vi.mock("convex/react", async () => (await import("../dues/__fixtures__/duesServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/cheques",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: vi.fn(),
}));

const open = () => openPart("cheques");
const headline = () => words(document.getElementById("cheques-status"));
const now = () => document.getElementById("cheques-status")!.closest("section")!;
const week = () => [...now().querySelectorAll("li")].map(words);
const group = (name: string) => screen.queryByRole("region", { name });
const heading = (name: string) => [...group(name)!.querySelector("h2")!.parentElement!.children].map(words).join(" ");
const idsIn = (name: string) => [...(group(name)?.querySelectorAll("[data-cheque]") ?? [])].map((row) => row.getAttribute("data-cheque"));
const main = () => within(now()).queryByRole("button")?.textContent;
const none = { HELD: page([]), RETURNED: page([]), DEPOSITED: page([]) };

// jsdom has no scrolling, which an open list of choices asks for.
beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  usualCheques();
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: vi.fn() });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a usual day", () => {
  test("the panel says how many are in hand, which are for the bank, and starts with the first", async () => {
    await open();
    expect(headline()).toBe("You have 5 cheques. 2 are dated today or earlier: 1,000 JOD.");
    expect(words(now())).toContain("1 cheque came back from the bank");
    expect(words(within(now()).getByRole("button"))).toBe("I deposited the cheque of Rania Haddad");
    expect(week()).toEqual([
      "Today 600 JOD", "Friday 25 None", "Saturday 26 None", "Sunday 27 None", "Monday 28 750 JOD", "Tuesday 29 None", "Wednesday 30 11,100 JOD",
    ]);
  });

  test("each cheque stands under its stored status, with the sum of its group", async () => {
    await open();
    expect(idsIn("Today and earlier")).toEqual(["late", "today"]);
    expect(idsIn("Came back from the bank")).toEqual(["back"]);
    expect(idsIn("At the bank")).toEqual(["bank"]);
    expect(idsIn("Coming up")).toEqual(["next", "finance", "far"]);
    expect(["Today and earlier", "Came back from the bank", "At the bank", "Coming up"].map(heading)).toEqual([
      "Today and earlier 1,000 JOD", "Came back from the bank 850 JOD", "At the bank 900 JOD", "Coming up 12,700 JOD",
    ]);
  });

  test("a closed row says whose it is, what for, where it is and how much, and an opened one the rest", async () => {
    await open();
    expect(words(rowOf("Aida Nassar").querySelector("summary"))).toBe(
      "Aida NassarInstalment 3 of 12 · 2021 Kia SportageCame back on 14 December850 JOD",
    );
    const said = words(openRow("Aida Nassar"));
    for (const fact of ["BankFirst Example Bank", "Cheque number000114", "Date on the cheque10 December", "Why it came backNo money in the account"])
      expect(said).toContain(fact);
    // What the closed line already says is not said again under it.
    expect(said.split("14 December").length).toBe(2);
    expect(words(openRow("Sami Zaid")).split("22 December").length).toBe(2);
    expect(words(openRow("First Example Finance"))).not.toContain("Written by");
  });

  test("the usual page asks for the three lists only, and for the others once they are opened", async () => {
    await open();
    expect(listsAsked()).toEqual(new Set(["HELD", "RETURNED", "DEPOSITED"]));
    expect(words(openRow("Other cheques"))).toContain("Dana Issa");
    expect(listsAsked()).toEqual(new Set(["HELD", "RETURNED", "DEPOSITED", "CLEARED"]));
  });
});

describe("a list that did not answer is never said to be empty", () => {
  const calm = /Nothing for the bank today|no cheque in hand/;

  test.each([["failed", new Error("synthetic")], ["loading", undefined]])("the cheques in hand: %s", async (_state, answer) => {
    lists({ HELD: answer, RETURNED: page([]), DEPOSITED: page([]) });
    await open();
    const said = words(document.querySelector("[data-accounting-page]"));
    expect(said).toContain(answer ? "We could not read the cheques in hand." : "Reading the cheques");
    expect(said).not.toMatch(calm);
    expect(said).not.toMatch(/None/);
  });

  test.each([["failed", new Error("synthetic"), "We could not check whether any came back"], ["loading", undefined, "Still checking whether any came back"]])(
    "those that came back: %s, so a page with nothing due is not green",
    async (_state, answer, note) => {
      lists({ HELD: page([NEXT]), RETURNED: answer });
      await open();
      expect(words(now())).toContain(note);
      expect(now().querySelector("p")!.className).not.toMatch(/2c664c/);
    },
  );

  test("one list that failed leaves the others standing, and can be asked again", async () => {
    lists({ DEPOSITED: new Error("synthetic") });
    await open();
    expect(headline()).toContain("You have 5 cheques.");
    expect(idsIn("Came back from the bank")).toEqual(["back"]);
    expect(words(group("At the bank"))).toContain("We could not read the cheques at the bank.");
    lists();
    forget();
    press(group("At the bank")!, "Try again");
    expect(idsIn("At the bank")).toEqual(["bank"]);
  });

  test("the cheques in hand can be asked again from the panel", async () => {
    lists({ HELD: new Error("synthetic") });
    await open();
    expect(idsIn("Came back from the bank")).toEqual(["back"]);
    lists();
    forget();
    press(now(), "Try again");
    expect(headline()).toContain("You have 5 cheques.");
  });

  test("the list at the end of the page fails by itself", async () => {
    lists({ CLEARED: new Error("synthetic") });
    await open();
    expect(words(openRow("Other cheques"))).toContain("We could not read these cheques.");
    expect(headline()).toContain("You have 5 cheques.");
  });
});

describe("a list with more rows than were read", () => {
  test("counts and sums say at least, and a day that was not reached is not known", async () => {
    lists({ HELD: page([LATE, TODAY, NEXT], true), RETURNED: page([BACK], true) });
    await open();
    // The rows reach the 28th, so today is known whole.
    expect(headline()).toBe("You have at least 3 cheques. 2 are dated today or earlier: 1,000 JOD.");
    expect(week()).toEqual([
      "Today 600 JOD", "Friday 25 None", "Saturday 26 None", "Sunday 27 None", "Monday 28 Not known", "Tuesday 29 Not known", "Wednesday 30 Not known",
    ]);
    expect(heading("Coming up")).toBe("Coming up at least 750 JOD");
    expect(heading("Today and earlier")).toBe("Today and earlier 1,000 JOD");
    expect(words(now())).toContain("Cheques that came back from the bank: at least 1");
    expect(heading("Came back from the bank")).toBe("Came back from the bank at least 850 JOD");
  });

  test("today itself is at least when the rows end today", async () => {
    lists({ HELD: page([LATE, TODAY], true) });
    await open();
    expect(headline()).toBe("You have at least 2 cheques. At least 2 are dated today or earlier: at least 1,000 JOD.");
    expect(week()[0]).toBe("Today Not known");
  });

  test("more can be read, from the group the unread ones belong to", async () => {
    const loadMore = vi.fn();
    lists({ HELD: page([LATE, TODAY, NEXT], true, loadMore) });
    await open();
    expect(within(group("Today and earlier")!).queryByRole("button", { name: /^Load/ })).toBeNull();
    press(group("Coming up")!, /^Load/);
    expect(loadMore).toHaveBeenCalledTimes(1);
  });

  test("a search says that the unread ones were not searched", async () => {
    lists({ HELD: page([LATE, TODAY, NEXT], true) });
    await open();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } });
    expect(words(screen.getByText("No cheque shown here has that name or number.").parentElement)).toContain(
      "Some cheques were not read, so they were not searched.",
    );
  });
});

describe("amounts", () => {
  test("two currencies are never added", async () => {
    lists({ ...none, HELD: page([TODAY, financeCheque("usd", "Lina Odeh", { chequeDate: december(24), amountMinor: 50_000, currency: "USD" })]) });
    await open();
    expect(headline()).toBe("You have 2 cheques. 2 are dated today or earlier: 600 JOD and 500 USD.");
  });

  test("a face that nobody confirmed is not an amount, and is not counted as one", async () => {
    const unknown = financeCheque("unknown", "Lina Odeh", { chequeDate: december(24), amount: 7_777, amountMinor: undefined, currency: undefined });
    lists({ ...none, HELD: page([TODAY, unknown]) });
    await open();
    expect(headline()).toBe("You have 2 cheques. 2 are dated today or earlier: at least 600 JOD.");
    const row = rowOf("First Example Finance");
    expect(words(row)).toContain("Amount not confirmed");
    expect(words(row)).not.toContain("7,777");
    expect(words(openRow("First Example Finance"))).toContain("Figure on record, not confirmed7,777");
  });

  test("a recorded face is shown, and not the older figure beside it", async () => {
    lists({ ...none, HELD: page([cheque("face", "Omar Khalil", { amount: 17_000, amountMinor: 20_000_500, currency: "JOD" })]) });
    await open();
    expect(headline()).toBe("You have 1 cheque. Its day has come: 20,000.500 JOD.");
  });

  test.each([["en", "JOD"], ["ar", "د.أ"]])("the fils are kept in every amount and total (%s)", async (locale, unit) => {
    vi.stubGlobal("localStorage", { getItem: () => locale, setItem: vi.fn() });
    const fils = { amount: 316.854, chequeDate: december(24) };
    lists({
      HELD: page([
        cheque("a", "Omar Khalil", fils), cheque("b", "Rania Haddad", fils),
        financeCheque("c", "Lina Odeh", { ...fils, drawerName: "Third Finance", amountMinor: 316_854 }),
      ]),
      RETURNED: page([{ ...BACK, ...fils }]),
      DEPOSITED: page([{ ...AT_BANK, ...fils }]),
      CLEARED: page([{ ...CLEARED, ...fils }]),
    });
    await open();
    // The total of the day: in the sentence, and in the week.
    expect(headline()).toContain(`950.562 ${unit}`);
    expect(week()[0]).toContain(`950.562 ${unit}`);
    for (const name of ["Omar Khalil", "Rania Haddad", "Third Finance", "Aida Nassar", "Sami Zaid"]) {
      expect(words(openRow(name))).toContain(`316.854 ${unit}`);
    }
    const last = [...document.querySelectorAll("details")].at(-1)!;
    last.open = true;
    fireEvent(last, new Event("toggle"));
    expect(words(openRow("Dana Issa"))).toContain(`316.854 ${unit}`);
    fireEvent.click(within(now()).getByRole("button"));
    expect(words(await screen.findByRole("dialog"))).toContain(`316.854 ${unit}`);
    // No place on the page, or in the window, says one of them with fewer decimals.
    expect(words(document.body)).not.toMatch(/316\.85(?!4)|950\.5(?!62)/);
  });

  test("someone who may not read the settings sees a figure without a guessed currency", async () => {
    server.permissions = server.permissions.filter((permission) => permission !== "view:settings");
    only(TODAY);
    await open();
    expect(headline()).toBe("You have 1 cheque. Its day has come: 600.");
  });

  test("a dealership that stored no settings counts in dinars", async () => {
    server.settings = null;
    only(TODAY);
    await open();
    expect(headline()).toBe("You have 1 cheque. Its day has come: 600 JOD.");
  });
});

describe("the dealership's own day", () => {
  const DAYS = [23, 24, 25].map((day) => cheque(`day-${day}`, `Day ${day}`, { chequeDate: december(day) }));
  // In Amman it is the 24th from 21:00 UTC on the 23rd until 21:00 UTC on the 24th.
  test.each([["just after midnight", Date.UTC(2026, 11, 23, 21, 5)], ["at noon", NOW], ["just before midnight", Date.UTC(2026, 11, 24, 20, 55)]])(
    "%s, yesterday's and today's are due and tomorrow's is not",
    async (_when, at) => {
      vi.setSystemTime(at);
      lists({ ...none, HELD: page(DAYS) });
      await open();
      expect(idsIn("Today and earlier")).toEqual(["day-23", "day-24"]);
      expect(idsIn("Coming up")).toEqual(["day-25"]);
      expect(words(rowOf("Day 23"))).toContain("Its date passed 1 day ago");
      expect(words(rowOf("Day 24"))).toContain("Dated today");
      expect(words(rowOf("Day 25"))).toContain("Dated 25 December");
    },
  );

  test("a date that was stored as a moment is the day it was here", async () => {
    // Midnight in Amman, which begins the 24th and the 25th, is still the day before in UTC.
    const midnight = (day: number) => cheque(`at-${day}`, `Day ${day}`, { chequeDate: Date.UTC(2026, 11, day - 1, 21) });
    lists({ ...none, HELD: page([midnight(24), midnight(25)]) });
    await open();
    expect(idsIn("Today and earlier")).toEqual(["at-24"]);
    expect(idsIn("Coming up")).toEqual(["at-25"]);
    expect(words(rowOf("Day 24"))).toContain("Dated today");
    expect(words(rowOf("Day 25"))).toContain("Dated 25 December");
  });

  describe("west of UTC, the next date is the earliest day", () => {
    // In New York the 27th lasts until 05:00 UTC on the 28th. A date is stored as midnight UTC, or as a moment of its day.
    const dated = (id: string, chequeDate: number) => cheque(id, "Omar Khalil", { chequeDate });
    beforeEach(() => {
      server.settings = { currency: "JOD", currencySymbol: "د.أ", timezone: "America/New_York" };
    });

    test("also when a later day stands before it in the list", async () => {
      lists({ ...none, HELD: page([dated("day-28", december(28)), dated("moment-27", december(28) + 60_000)]) });
      await open();
      expect(headline()).toBe("You have 2 cheques. The next date is 27 December: 600 JOD.");
    });

    test("and its sum is at least, for as long as an unread cheque can be of that day", async () => {
      lists({ ...none, HELD: page([dated("moment-27", december(27) + 82_800_000), dated("day-28", december(28))], true) });
      await open();
      expect(headline()).toBe("You have at least 2 cheques. The next date is 27 December: at least 600 JOD.");
    });

    test("and it is only the earliest one read, for as long as an unread cheque can be of a day before it", async () => {
      const first = [dated("day-28", december(28)), dated("also-28", december(28))];
      lists({ ...none, HELD: page(first, true) });
      const { changed } = await open();
      expect(headline()).toBe("You have at least 2 cheques. The earliest date we read so far is 28 December: at least 1,200 JOD.");
      // What was not read yet begins with 00:01 UTC on the 28th, and that is still the 27th there.
      changed(() => lists({ ...none, HELD: page([...first, dated("moment-27", december(28) + 60_000)]) }));
      expect(headline()).toBe("You have 3 cheques. The next date is 27 December: 600 JOD.");
    });
  });
});

describe("nothing for the bank", () => {
  test("a calm line with the next date, once everything was read", async () => {
    lists({ ...none, HELD: page([NEXT, FAR]) });
    await open();
    expect(headline()).toBe("You have 2 cheques. The next date is 28 December: 750 JOD.");
    expect(now().querySelector("p")!.textContent).toBe("Nothing for the bank today");
    expect(now().querySelector("p")!.className).toMatch(/2c664c/);
    expect(main()).toBeUndefined();
  });

  test("a cheque that came back is not calm", async () => {
    lists({ ...none, HELD: page([NEXT]), RETURNED: page([BACK]) });
    await open();
    expect(now().querySelector("p")!.textContent).toBe("1 cheque came back from the bank");
    expect(now().querySelector("p")!.className).not.toMatch(/2c664c/);
  });

  test("no cheques at all", async () => {
    lists(none);
    await open();
    expect(headline()).toBe("There is no cheque in hand.");
    expect(week()).toEqual([]);
    expect(screen.queryByRole("searchbox")).toBeNull();
  });
});

describe("what is offered", () => {
  const ACTS: [string, ChequeRow, string[]][] = [
    ["HELD", TODAY, ["I deposited it", "It cleared", "It came back", "They replaced it"]],
    ["DEPOSITED", AT_BANK, ["It cleared", "It came back", "They replaced it"]],
    ["RETURNED", BACK, ["They replaced it"]],
    ["CLEARED", CLEARED, []],
    ["REPLACED", cheque("replaced", "Dana Issa", { status: "REPLACED" }), []],
    ["CANCELLED", cheque("cancelled", "Dana Issa", { status: "CANCELLED" }), []],
    ["finance HELD", FINANCE, ["I deposited it", "It came back"]],
    ["finance DEPOSITED", financeCheque("fd", "Lina Odeh", { status: "DEPOSITED" }), ["It came back"]],
    ["finance RETURNED", financeCheque("fr", "Lina Odeh", { status: "RETURNED" }), []],
    ["finance CLEARED", financeCheque("fc", "Lina Odeh", { status: "CLEARED" }), []],
  ];
  /** Opens the one cheque there is, wherever its status puts it. */
  async function row(only_: ChequeRow) {
    only(only_);
    await open();
    const title = only_.isFinanceCompanyCheque ? "First Example Finance" : only_.customerName;
    if (!["HELD", "DEPOSITED", "RETURNED"].includes(only_.status)) {
      openRow("Other cheques");
      if (only_.status !== "CLEARED") {
        fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
        fireEvent.click(await screen.findByRole("option", { name: only_.status === "REPLACED" ? "Replaced" : "Cancelled" }));
      }
    }
    return openRow(title);
  }

  test.each(ACTS)("%s: exactly the actions of the decision record", async (_name, one, acts) => {
    expect(within(await row(one)).queryAllByRole("button").map(words)).toEqual(acts);
  });

  test.each(ACTS)("%s: no button for someone who may only look", async (_name, one) => {
    server.permissions = LOOKS_ONLY;
    expect(within(await row(one)).queryAllByRole("button")).toEqual([]);
    expect(within(now()).queryByRole("button")).toBeNull();
    expect(screen.queryByRole("link", { name: "We got a cheque" })).toBeNull();
    expect(screen.getByText(/You can look only/)).toBeTruthy();
  });

  test("a cleared cheque says once why its return is not offered, and offers it when the pilot allows it", async () => {
    lists({ CLEARED: page([CLEARED, cheque("cleared-2", "Zaid Amer", { status: "CLEARED" })]) });
    await open();
    expect(words(openRow("Other cheques")).split("is not available during the pilot").length).toBe(2);
    expect(actsOn(CLEARED, false)).toEqual(["return"]);
    expect(actsOn(financeCheque("fc", "Lina Odeh", { status: "CLEARED" }), false)).toEqual([]);
  });

  test("a finance company cheque names its drawer and its customer, and leads to its deal", async () => {
    const one = await row(FINANCE);
    expect(words(one)).toContain("Lina Odeh");
    expect(words(one)).toContain("It clears from its deal, not from here.");
    expect(within(one).getByRole("link", { name: "Open the deal" }).getAttribute("href")).toBe("/org-a/applications/deal-1/deal");
  });

  // The page of a deal asks for view:sales, and for nothing else.
  test.each([["view:sales", 0], ["view:finance_applications", 1]])("the deal is offered to whoever may open it: without %s", async (missing, links) => {
    server.permissions = server.permissions.filter((permission) => permission !== missing);
    expect(within(await row(FINANCE)).queryAllByRole("link")).toHaveLength(links);
  });

  test("a drawer that was never confirmed is not guessed", async () => {
    only({ ...FINANCE, drawerName: null });
    await open();
    expect(words(openRow("Finance company cheque"))).toContain("Written byNot confirmed");
  });

  test("a cheque that came back leads to all the debts, says so, and does not say that it is still owed", async () => {
    const one = await row(BACK);
    expect(within(one).getByRole("link", { name: "See everyone who owes us" }).getAttribute("href")).toBe("/org-a/accounting/dues");
    expect(words(one)).not.toMatch(/still owe/i);
  });
});

describe("a cheque of a cancelled sale", () => {
  const CANCELLED_SALE = { ...LATE, invoiceSaleStatus: "CANCELLED" };

  test("says so on its row, and is never the one to start with", async () => {
    lists({ HELD: page([CANCELLED_SALE, TODAY]) });
    await open();
    expect(words(rowOf("Rania Haddad"))).toContain("Sale cancelled: return this cheque to the customer");
    expect(main()?.replace(/[\u2066-\u2069]/g, "")).toBe("I deposited the cheque of Omar Khalil");
    expect(words(now())).toContain("1 of them is for a cancelled sale and goes back to the customer");
    // Its 400 are not among what goes to the bank.
    expect(headline()).toBe("You have 2 cheques. One of them goes to the bank: 600 JOD.");
  });

  test("alone, there is nothing to start with", async () => {
    only(CANCELLED_SALE);
    await open();
    expect(main()).toBeUndefined();
    expect(headline()).toBe("You have 1 cheque. Its day has come: 400 JOD.");
  });

  test("at the bank, it says that it becomes the customer's credit", async () => {
    only({ ...AT_BANK, invoiceSaleStatus: "CANCELLED" });
    await open();
    expect(words(rowOf("Sami Zaid"))).toContain("Sale cancelled: becomes customer credit when cleared");
  });
});

describe("finding a cheque", () => {
  test("by name or by number, over every group", async () => {
    await open();
    const shown = () => [...document.querySelectorAll("section [data-cheque]")].map((row) => row.getAttribute("data-cheque"));
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "hani" } });
    expect(shown()).toEqual(["next", "far"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "000114" } });
    expect(shown()).toEqual(["back"]);
    // The sum of a whole group is not said over one row of it.
    expect(heading("Came back from the bank")).toBe("Came back from the bank");
  });

  test.each([
    ["without the vowel marks", "محمد احمد", "marked"],
    ["with vowel marks that the name does not have", "سَارَة", "bare"],
    ["with a letter that was stretched", "ســاره", "bare"],
    ["without the accent", "jose", "accent"],
    ["with Arabic digits", "٠٠٠١٢٨", "bare"],
    ["with a Hindi vowel sign, which is not a mark to leave out", "रवि", "ravi"],
  ])("however it is written: %s", async (_how, typed, found) => {
    lists({ HELD: page([
      cheque("marked", "مُحَمَّد أحمد"), cheque("bare", "سارة", { chequeNumber: "000128" }), cheque("accent", "José Haddad"),
      cheque("ravi", "रवि"), cheque("another", "रवी"),
    ]) });
    await open();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: typed } });
    expect([...document.querySelectorAll("section [data-cheque]")].map((row) => row.getAttribute("data-cheque"))).toEqual([found]);
  });

  test("by group", async () => {
    await open();
    press(screen.getByRole("group", { name: "Which cheques" }), "At the bank");
    expect(group("At the bank")).toBeTruthy();
    expect(group("Coming up")).toBeNull();
  });
});

test("the page leads back to accounting, and to the debts for a new cheque", async () => {
  await open();
  expect(screen.getByRole("link", { name: "Back to accounting" }).getAttribute("href")).toBe("/org-a/accounting");
  expect(screen.getByRole("link", { name: "We got a cheque" }).getAttribute("href")).toBe("/org-a/accounting/dues");
});
