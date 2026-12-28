/**
 * SCRUM-1207: who has to pay us, and whether anyone is late, through the page's real address with the reads answered
 * here. The rules are in docs/adr/2026-12-25-scrum1207-dues-page.md.
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { ConvexError } from "convex/values";
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import {
  askedFor, DEBTS, debtsOf, december, invoice, item, LOOKS_ONLY, NOW, OMAR, owing, PEOPLE, person, RECORDED, recorded, server, totals, TOTALS, usualDay,
} from "./__fixtures__/duesServer";
import { debtIn, headline, names, now, openPart, openRow, press, rowOf, told, words } from "./__fixtures__/openDues";

vi.mock("convex/react", async () => (await import("./__fixtures__/duesServer")).convexReact());
vi.mock("next/navigation", () => ({
  useParams: () => ({ orgId: "org-a" }),
  usePathname: () => "/org-a/accounting/dues",
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  notFound: vi.fn(),
}));

const main = () => document.querySelector("main")!;
const link = (name: string | RegExp, place: HTMLElement = main()) => within(place).queryByRole("link", { name })?.getAttribute("href");
const button = (name: string | RegExp, place: HTMLElement = main()) => within(place).queryByRole("button", { name });
const CALM = /nobody is late|does not owe|no customer owes/i;

beforeAll(() => {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  usualDay();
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

describe("the sentence at the top", () => {
  test("says what customers owe, how much of it is late, and how many are", async () => {
    await openPart();
    expect(headline()).toBe("Customers owe us 15,900 JOD, and 1,850 JOD of it is late.");
    expect(words(now())).toContain("2 customers are late");
    expect(now()!.querySelector("[data-split]")).toBeTruthy();
  });

  test("a total read in part says at least, in the sentence and on every row, and draws no split", async () => {
    server.answers[TOTALS] = totals({ complete: false });
    await openPart();
    expect(headline()).toBe("Customers owe us at least 15,900 JOD, and at least 1,850 JOD of it is late.");
    expect(words(now())).toContain("2 or more customers are late");
    expect(words(now())).toContain("We could not read every debt.");
    expect(now()!.querySelector("[data-split]")).toBeNull();
    expect(words(rowOf("Omar Khalil"))).toContain("At least 1,250 JOD is late");
    for (const { name, amount } of PEOPLE) expect(words(rowOf(name))).toContain(`at least ${amount.toLocaleString("en")} JOD`);
  });

  test("nothing late in a total read in part is not calm, and has nobody to start with", async () => {
    server.answers[TOTALS] = totals({ complete: false, late: 0, top: [person("Aida Nassar", 9_800)] });
    await openPart();
    expect(headline()).toBe("Customers owe us at least 15,900 JOD.");
    expect(words(main())).not.toMatch(CALM);
    expect(words(now())).toContain("somebody may be late without showing here");
    expect(button(/^Start with/)).toBeNull();
  });

  test.each([
    ["failed", new Error("lost")],
    ["refused", { currency: "JOD", customers: 40 }],
    ["read in part with nothing in it", totals({ amount: 0, late: 0, complete: false, customers: 0, top: [] })],
  ])("a total that is %s is neither zero nor calm", async (_, answer) => {
    server.answers[TOTALS] = answer;
    await openPart();
    expect(headline()).toBe("We could not work out what customers owe us.");
    expect(words(now())).not.toMatch(/\d/);
    expect(words(main())).not.toMatch(CALM);
    expect(names()).toEqual([]);
  });

  test("a total still loading says so, and shows no figure and no calm line", async () => {
    server.answers[TOTALS] = undefined;
    await openPart();
    expect(screen.getByText("Adding up what customers owe us")).toBeTruthy();
    expect(headline()).toBe("");
    expect(words(main())).not.toMatch(/\d|nobody is late|no customer owes/i);
  });

  test("a failed total is asked again by its button", async () => {
    server.answers[TOTALS] = new Error("lost");
    await openPart();
    press(now()!, "Try again");
    server.answers[TOTALS] = totals();
    await waitFor(() => expect(headline()).toBe("Customers owe us 15,900 JOD, and 1,850 JOD of it is late."));
  });

  test("nobody late is said calmly, without a main button", async () => {
    server.answers[TOTALS] = totals({ late: 0, top: [person("Aida Nassar", 9_800), person("Hani Saleh", 6_100)] });
    await openPart();
    expect(headline()).toBe("Customers owe us 15,900 JOD.");
    expect(words(now())).toContain("Nobody is late");
    expect(button(/^Start with/)).toBeNull();
    // One group only: there is nothing to filter.
    expect(screen.queryByRole("group", { name: "Which customers" })).toBeNull();
  });

  test("all of it late is said so, and draws no split", async () => {
    server.answers[TOTALS] = totals({ amount: 600, late: 600, customers: 1, top: [person("Rania Haddad", 600, 600)] });
    await openPart();
    expect(headline()).toBe("Customers owe us 600 JOD, and all of it is late.");
    expect(words(now())).toContain("1 customer is late");
    expect(now()!.querySelector("[data-split]")).toBeNull();
    expect(words(rowOf("Rania Haddad"))).toContain("All of it is late");
  });

  test("nothing owed, read in full, is an empty page that says what will show here", async () => {
    server.answers[TOTALS] = totals({ amount: 0, late: 0, count: 0, customers: 0, top: [] });
    await openPart();
    expect(headline()).toBe("No customer owes us anything.");
    expect(words(now())).toContain("When you sell on instalments");
    expect(screen.queryByRole("searchbox")).toBeNull();
  });
});

describe("the people", () => {
  test("stand in two groups, in the server's order, each with what is late and the whole", async () => {
    await openPart();
    expect(names()).toEqual(["Omar Khalil", "Rania Haddad", "Aida Nassar", "Hani Saleh"]);
    const late = screen.getByRole("region", { name: "Late" });
    expect([...late.querySelectorAll("details")].map((row) => words(row.querySelector("summary")))).toEqual([
      "Omar Khalil1,250 JOD is late3,100 JOD",
      "Rania HaddadAll of it is late600 JOD",
    ]);
    expect(words(screen.getByRole("region", { name: "Not late yet" }))).toContain("Aida Nassar9,800 JOD");
    expect(late.querySelectorAll("[data-late]")).toHaveLength(2);
  });

  test.each([
    ["en", "We do not know if these are late", "Not known", /not late|largest|most late/i],
    ["ar", "ما بنعرف إذا هدول متأخرين", "مش معروف", /مش متأخرين|لسا ما إجا|بالأول/],
  ])("in a total read in part, whoever was not seen late is not called on time (%s)", async (locale, heading, filter, claims) => {
    vi.stubGlobal("localStorage", { getItem: () => locale, setItem: vi.fn() });
    server.answers[TOTALS] = totals({ complete: false });
    await openPart();
    const unknown = screen.getByRole("region", { name: heading });
    expect([...unknown.querySelectorAll("details")]).toEqual([rowOf("Aida Nassar"), rowOf("Hani Saleh")]);
    expect(words(main())).not.toMatch(claims);
    expect(document.querySelectorAll("[data-bar]")).toHaveLength(4);
    expect(document.querySelectorAll("[data-late]")).toHaveLength(0);
    press(main(), filter);
    expect(names()).toEqual(["Aida Nassar", "Hani Saleh"]);
  });

  test("the main button opens the latest person's row and goes to it, also when a filter or a search hides it", async () => {
    await openPart();
    press(main(), "Not late");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "hani" } });
    expect(names()).toEqual(["Hani Saleh"]);
    press(main(), "Start with \u2068Omar Khalil\u2069");
    expect(names()).toHaveLength(4);
    const row = rowOf("Omar Khalil");
    expect(row.open).toBe(true);
    expect(document.activeElement).toBe(row.querySelector("summary"));
  });

  test("the filter and the search keep whom they say", async () => {
    await openPart();
    press(main(), "Late");
    expect(names()).toEqual(["Omar Khalil", "Rania Haddad"]);
    press(main(), "Not late");
    expect(names()).toEqual(["Aida Nassar", "Hani Saleh"]);
    press(main(), "All");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "  HADDAD rania " } });
    expect(names()).toEqual(["Rania Haddad"]);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } });
    expect(screen.getByText("Nobody shown here has that name.")).toBeTruthy();
    press(main(), "Clear search");
    expect(names()).toHaveLength(4);
  });

  test.each([
    ["احمد", "أحمد"], ["مـــحمّد", "محمد"], ["مُحَمَّد", "محمد"], ["محمد", "مُحَمَّد"], ["فاطمه", "فاطمة"], ["منى", "مني"],
    ["jose", "José"], ["ZOE", "Zoe\u0308"], ["Müller", "Muller"], ["ος", "ΟΣ\u093eA"],
  ])("a name is found however its letters are written: %s finds %s", async (typed, name) => {
    server.answers[TOTALS] = totals({ top: [...PEOPLE.slice(0, 3), person(name, 2_400)] });
    await openPart();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: typed } });
    expect(names()).toEqual([name]);
  });

  test("a vowel sign of another script stays part of the name", async () => {
    server.answers[TOTALS] = totals({ top: [...PEOPLE.slice(0, 3), person("\u0915", 2_400)] });
    await openPart();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "\u0915\u093e" } });
    expect(screen.getByText("Nobody shown here has that name.")).toBeTruthy();
  });

  test("more people than were read is said, with the way to the rest", async () => {
    server.answers[TOTALS] = totals({ customers: 63 });
    await openPart();
    expect(screen.getByText(/^These are 4 of the 63 customers who owe us\./)).toBeTruthy();
    press(main(), "Open the recorded debts");
    expect(rowOf("All recorded debts").open).toBe(true);
  });

  test("nothing is said about more people when everyone was read", async () => {
    await openPart();
    expect(words(main())).not.toContain("These are");
  });

  test("everyone read is late and there are more: the count is a floor", async () => {
    server.answers[TOTALS] = totals({ customers: 63, top: PEOPLE.slice(0, 2) });
    await openPart();
    expect(words(now())).toContain("2 or more customers are late");
  });
});

describe("one person's debts", () => {
  test("are asked for only when their row is open", async () => {
    await openPart();
    expect(askedFor(DEBTS)).toEqual([]);
    openRow("Omar Khalil");
    expect(new Set(askedFor(DEBTS).map(({ customerId }) => customerId))).toEqual(new Set(["customer-omar"]));
  });

  test("say what each is for, its instalment and car, when it is due and how much it is", async () => {
    await openPart();
    const row = openRow("Omar Khalil");
    const late = words(debtIn(row, "Instalment"));
    for (const part of ["Instalment 3 of 12", "2021 Kia Sportage", "Late by 12 days", "since 12 December", "250 JOD"]) expect(late).toContain(part);
  });

  test("due today is not late, and the days on each side of it are what they are", async () => {
    server.answers[DEBTS] = () =>
      debtsOf([
        item({ receivableId: "a" as never, title: "Before", dueDate: december(23), late: true }),
        item({ receivableId: "b" as never, title: "Now", dueDate: december(24), late: false }),
        item({ receivableId: "c" as never, title: "After", dueDate: december(25), late: false }),
      ]);
    await openPart();
    const row = openRow("Omar Khalil");
    expect(words(debtIn(row, "Before"))).toContain("Late by 1 day");
    expect(words(debtIn(row, "Now"))).toContain("Due today");
    expect(words(debtIn(row, "Now"))).not.toMatch(/late/i);
    expect(words(debtIn(row, "After"))).toContain("Due 25 December");
  });

  test("a debt the server calls late says so even when this device's day does not agree", async () => {
    server.permissions = server.permissions.filter((permission) => permission !== "view:settings");
    server.answers[DEBTS] = () => debtsOf([item({ title: "Edge", dueDate: december(24), late: true })]);
    await openPart();
    const line = words(debtIn(openRow("Omar Khalil"), "Edge"));
    expect(line).toContain("Late");
    expect(line).not.toMatch(/due today|0 days/i);
  });

  test("an invoice says it is paid from its deal, leads to the customer, and has no button", async () => {
    await openPart();
    const line = debtIn(openRow("Omar Khalil"), "Invoice INV-000417");
    expect(words(line)).toContain("2,000 JOD");
    expect(words(line)).toContain("Paid from its deal");
    expect(within(line).queryAllByRole("button")).toEqual([]);
    expect(link("Open the customer's page", line)).toBe("/org-a/customers/customer-omar");
  });

  test("one failed read leaves the others standing, and is asked again by itself", async () => {
    server.answers[DEBTS] = ({ customerId }: { customerId: string }) => (customerId === "customer-omar" ? new Error("lost") : debtsOf([item({ title: "Stands" })]));
    const { changed } = await openPart();
    const omar = openRow("Omar Khalil");
    const rania = openRow("Rania Haddad");
    expect(words(omar)).toContain("We could not read what this customer owes.");
    expect(words(omar)).not.toContain("Nothing is open");
    expect(words(rania)).toContain("Stands");
    expect(headline()).toBe("Customers owe us 15,900 JOD, and 1,850 JOD of it is late.");
    press(omar, "Try again");
    changed(() => (server.answers[DEBTS] = () => debtsOf([item({ title: "Came back" })])));
    await waitFor(() => expect(words(omar)).toContain("Came back"));
  });

  test("debts read in part say at least, and none of them read is not none", async () => {
    server.answers[DEBTS] = ({ customerId }: { customerId: string }) =>
      debtsOf(customerId === "customer-omar" ? [item()] : [], { complete: false });
    await openPart();
    expect(words(openRow("Omar Khalil"))).toContain("This customer owes at least 250 JOD.");
    const empty = words(openRow("Rania Haddad"));
    expect(empty).toContain("We could not read what this customer owes.");
    expect(empty).not.toContain("Nothing is open");
  });

  test("a sum that differs from the row leaves both figures as they were read", async () => {
    server.answers[DEBTS] = () => debtsOf([item({ outstandingAmount: 40 })]);
    await openPart();
    const row = openRow("Omar Khalil");
    expect(words(row.querySelector("summary"))).toContain("3,100 JOD");
    expect(words(debtIn(row, "Instalment"))).toContain("40 JOD");
  });

  test("a removed customer who still owes is said to be removed", async () => {
    server.answers[DEBTS] = () => new ConvexError("Customer not found in this organization.");
    await openPart();
    expect(words(openRow("Omar Khalil"))).toContain("This customer was removed");
  });

  test("stay open and in view while the same day is asked about again", async () => {
    server.permissions = server.permissions.filter((permission) => permission !== "view:settings");
    let answered = true;
    server.answers[TOTALS] = () => (answered ? totals() : undefined);
    server.answers[DEBTS] = () => (answered ? debtsOf(OMAR) : undefined);
    const { changed } = await openPart();
    const row = openRow("Omar Khalil");
    answered = false;
    vi.setSystemTime(NOW + 20 * 60_000);
    act(() => void vi.advanceTimersByTime?.(0));
    changed(() => {});
    expect(rowOf("Omar Khalil")).toBe(row);
    expect(words(row)).toContain("Late by 12 days");
  });
});

describe("who sees what", () => {
  test("without view:customers only the recorded debts show, and no customer read is asked", async () => {
    server.permissions = server.permissions.filter((permission) => permission !== "view:customers");
    await openPart();
    expect(server.asked.filter(({ name }) => name.startsWith("customerFacts"))).toEqual([]);
    expect(now()).toBeNull();
    expect(screen.getByText(/Invoices of sales are not in this list, so there is no total\./)).toBeTruthy();
    expect(await screen.findByText("Instalment 3 of 12", { exact: false })).toBeTruthy();
  });

  test("without manage:finance there is no button that records anything", async () => {
    server.permissions = LOOKS_ONLY;
    await openPart();
    openRow("Omar Khalil");
    openRow("All recorded debts");
    expect(screen.getAllByText("Omar Khalil", { exact: false }).length).toBeGreaterThan(1);
    expect(button(/record a|we got a cheque|ask for/i)).toBeNull();
    expect(document.querySelector('[aria-haspopup="dialog"]')).toBeNull();
    expect(screen.getByText("You can look only. The accountant records, and the manager approves.")).toBeTruthy();
  });

  test.each([
    ["manage:finance", true],
    ["approve:requests", true],
    ["view:sales", false],
  ])("with %s the way to the requests is offered: %s", async (permission, offered) => {
    server.permissions = ["view:finance", "view:customers", permission];
    await openPart();
    expect(link(/^Requests about debts/)).toBe(offered ? "/org-a/accounting/collection-requests" : undefined);
    expect(link(/^Payments we received/)).toBe("/org-a/accounting/payments");
  });

  test("the ways to the other pages are whole addresses", async () => {
    await openPart();
    expect(link("Finance companies")).toBe("/org-a/accounting/finance-dues");
    expect(link("Cheques")).toBe("/org-a/accounting/cheques");
    expect(link(/^Payment links/)).toBe("/org-a/accounting/payment-links");
    expect(link(/^Collection reports/)).toBe("/org-a/accounting/collection-reports");
    expect(link(/Back to accounting/)).toBe("/org-a/accounting");
  });
});

describe("the end of the page", () => {
  test("all recorded debts are read only when their row is open, by status, and in pages", async () => {
    const more = vi.fn();
    server.answers[RECORDED] = { results: [recorded()], status: "CanLoadMore", loadMore: more };
    await openPart();
    expect(askedFor(RECORDED)).toEqual([]);
    const row = openRow("All recorded debts");
    expect(askedFor(RECORDED)[0]).toEqual({ orgId: "org-a", status: undefined, initialNumItems: 25 });
    expect(words(row)).toContain("Invoices of sales are not in this list.");
    press(row, "Load More");
    expect(more).toHaveBeenCalledWith(25);
    fireEvent.keyDown(within(row).getByRole("combobox", { name: "Status of the debt" }), { key: "ArrowDown" });
    const list = await screen.findByRole("listbox");
    expect(within(list).getAllByRole("option").map(words)).toEqual([
      "All", "Open", "Partially Paid", "Overdue", "Rescheduled", "Paid", "Cancelled", "Refunded",
    ]);
    fireEvent.click(within(list).getByRole("option", { name: "Paid" }));
    await waitFor(() => expect(askedFor(RECORDED).at(-1)).toMatchObject({ status: "PAID" }));
  });

  test("a recorded debt says who, what, when, its status and what is left", async () => {
    await openPart();
    const line = words(debtIn(openRow("All recorded debts"), "Omar Khalil"));
    for (const part of ["Instalment 3 of 12", "Internal Installment", "2021 Kia Sportage", "Open", "Due 12 December", "250 JOD", "of 400 JOD"])
      expect(line).toContain(part);
  });

  describe("an amount is said to the last fils", () => {
    const fils = recorded({ originalAmount: 400.5, outstandingAmount: 316.854 });
    beforeEach(() => {
      server.answers[RECORDED] = { results: [fils, recorded({ _id: "row-least", customerName: "Aida Nassar", outstandingAmount: 0.004 })], status: "Exhausted" };
      server.answers["collections:listReceivablesDueBetween"] = [{ ...fils, dueDate: NOW }];
      server.answers[DEBTS] = () => debtsOf([item({ outstandingAmount: 316.854 })]);
    });

    test.each([
      ["with the settings as they are first stored", "en", () => {}, "JOD"],
      ["in Arabic", "ar", () => {}, "د.أ"],
      ["in another currency of three decimals", "en", () => (server.settings = { ...server.settings!, currency: "KWD", currencySymbol: "د.ك" }), "KWD"],
      ["before any settings were stored, in the server's own default", "en", () => (server.settings = null), "JOD"],
      ["without a currency, for a reader who may not see the settings", "en", () => (server.permissions = server.permissions.filter((one) => one !== "view:settings")), ""],
    ])("%s", async (_case, locale, set, currency) => {
      vi.stubGlobal("localStorage", { getItem: () => locale, setItem: vi.fn() });
      set();
      await openPart();
      const said = (amount: string) => (currency ? `${amount} ${currency}` : amount);
      const row = openRow(locale === "ar" ? "كل الديون المسجّلة" : "All recorded debts");
      const amounts = (name: string) => [...debtIn(row, name).querySelectorAll(".text-end p")].map(words);
      expect(amounts("Omar Khalil")).toEqual([said("316.854"), said(locale === "ar" ? "من أصل 400.500" : "of 400.500")]);
      expect(amounts("Aida Nassar")[0]).toBe(said("0.004"));
      const month = openRow(locale === "ar" ? "حسب الشهر" : "By month");
      expect(words(month.querySelector(".text-end .font-semibold"))).toBe(said("316.854"));
    });

    test("a debt is the same figure in its person's row and among the recorded ones", async () => {
      await openPart();
      const figure = (line: HTMLElement) => words(line.querySelector(".text-end p"));
      expect(figure(debtIn(openRow("Omar Khalil"), "Instalment"))).toBe("316.854 JOD");
      expect(figure(debtIn(openRow("All recorded debts"), "Omar Khalil"))).toBe("316.854 JOD");
    });
  });

  test("the recorded debts still loading are not said to be none, and none is said by status", async () => {
    server.answers[RECORDED] = undefined;
    const { changed } = await openPart();
    const row = openRow("All recorded debts");
    expect(words(row)).toContain("Reading the recorded debts");
    expect(words(row)).not.toContain("No debt was recorded yet.");
    changed(() => (server.answers[RECORDED] = { results: [], status: "Exhausted" }));
    expect(words(row)).toContain("No debt was recorded yet.");
  });

  test("a list that fails says so in its own row, and the rest stands", async () => {
    server.answers[RECORDED] = new Error("lost");
    await openPart();
    expect(words(openRow("All recorded debts"))).toContain("We could not read the recorded debts.");
    expect(headline()).toBe("Customers owe us 15,900 JOD, and 1,850 JOD of it is late.");
  });

  test("the reason a refund is not offered is said once", async () => {
    await openPart();
    expect(words(openRow("All recorded debts")).split("A refund on a recorded debt is not available").length).toBe(2);
  });

  test("the month calendar is read only when its row is open", async () => {
    await openPart();
    expect(askedFor("collections:listReceivablesDueBetween")).toEqual([]);
    openRow("By month");
    // From the first moment of December to its last, on this device's calendar.
    const december1 = new Date(2026, 11, 1).getTime();
    const january1 = new Date(2027, 0, 1).getTime();
    expect(askedFor("collections:listReceivablesDueBetween")[0]).toEqual({ orgId: "org-a", startDate: december1, endDate: january1 - 1 });
  });

  test("a row that was closed again asks for nothing more", async () => {
    await openPart();
    const row = openRow("Omar Khalil") as HTMLDetailsElement;
    row.open = false;
    told(row);
    server.asked = [];
    press(main(), "Late");
    expect(askedFor(DEBTS)).toEqual([]);
  });
});

test("an owing with an invoice only still names the person, with no payment to record", async () => {
  server.answers[TOTALS] = { currency: "JOD", customers: 40, owing: owing({ amount: 2_000, late: 0, customers: 1, top: [person("Aida Nassar", 2_000)] }) };
  server.answers[DEBTS] = () => debtsOf([invoice()]);
  await openPart();
  const row = openRow("Aida Nassar");
  expect(words(row)).toContain("Invoice INV-000417");
  expect(within(row).queryAllByRole("button")).toEqual([]);
});
