import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import { dictionaries } from "@/lib/i18n/dictionaries";
import {
  ALL, asked, customer, factsOf, id, noDeal, openDeal, ORG, owes, resetServer, server, totalsOf,
} from "./__fixtures__/customersServer";
import { button, openCustomers, press, rowNames, rowOf, type } from "./__fixtures__/openCustomers";

vi.mock("convex/react", async () => (await import("./__fixtures__/customersServer")).convexReact);
vi.mock("next/navigation", async () => (await import("./__fixtures__/customersServer")).nextNavigation);

const TOTALS = "customerFacts:totals";
const FACTS = "customerFacts:forList";
const SEARCH = "Search by name, phone or national ID";
const failed = () => new Error("synthetic failure");
const top = (count: number) =>
  Array.from({ length: count }, (_, at) => ({ customerId: id(`D${at}`), name: `Debtor ${at} Synthetic`, amount: 100, late: at === 0 ? 40 : 0 }));
const text = () => document.body.textContent ?? "";

/** Two customers: one owes and has a deal, the other neither. */
function usual() {
  server.list = { results: [customer("Aida"), customer("Basel")], status: "Exhausted" };
  server.answers[TOTALS] = totalsOf(2, {
    ...owes(300, 120), customers: 1, top: [{ customerId: id("Aida"), name: "Aida Synthetic", amount: 300, late: 120 }],
  });
  server.answers[FACTS] = factsOf({ Aida: { owed: owes(300, 120), deal: openDeal() }, Basel: { owed: owes(0), deal: noDeal } });
}

beforeEach(() => {
  resetServer();
  vi.stubGlobal("localStorage", { getItem: () => "en", setItem: () => {}, removeItem: () => {} });
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal("CSS", { escape: (name: string) => name });
  Element.prototype.scrollIntoView = vi.fn();
  // React reports every read that fails in these tests.
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("the top of the page", () => {
  test("says who owes, how much is late, and leads to the money", () => {
    usual();
    openCustomers();
    const now = screen.getByRole("region", { name: /You have 2 customers/ });
    expect(now.textContent).toContain("One customer owes us");
    expect(now.textContent).toMatch(/Needed now: .*120.* is late/);
    expect(within(now).getByRole("link", { name: "Follow up the money" }).getAttribute("href")).toContain(`/${ORG}/`);
    fireEvent.click(within(now).getByRole("button", { name: /Aida Synthetic/ }));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  test("while the totals are pending, nobody is said to owe or not to owe", () => {
    usual();
    server.answers[TOTALS] = () => undefined;
    openCustomers();
    expect(text()).not.toMatch(/Nobody owes|Nothing is needed|Needed now|Nothing is late/);
    expect(screen.queryByRole("button", { name: "Owe us" })).toBeNull();
    expect(rowOf("Aida")).toBeTruthy();
  });

  test("nobody owes: nothing is needed, and only when every amount was read", () => {
    usual();
    server.answers[TOTALS] = totalsOf(2, { complete: true });
    const page = openCustomers();
    expect(text()).toContain("Nothing is needed now");
    expect(text()).toContain("Nobody owes us anything.");
    page.changed(() => { server.answers[TOTALS] = totalsOf(2, { complete: false }); });
    expect(text()).not.toMatch(/Nothing is needed now|Nobody owes/);
    expect(text()).toContain("We could not count everything");
  });

  test("totals that could not all be read give no figure at all, only the way to follow it up", () => {
    usual();
    server.answers[TOTALS] = totalsOf(9, { ...owes(500, 500, false), customers: 3, top: top(3) });
    openCustomers();
    const now = screen.getByRole("region", { name: /We could not count everything/ });
    expect(now.textContent).toContain("Not everything could be checked");
    expect(now.textContent).not.toMatch(/500|100|Debtor|at least|or more|is late|not late|in all|3 /i);
    expect(within(now).getByRole("link", { name: "Follow up the money" }).getAttribute("href")).toContain("section=receivables");
  });

  // The address of accounting opens its first tab, which has neither a full figure nor the other debtors.
  test.each(["en", "ar"] as const)("the way to accounting names the tab to open and promises nothing in it (%s)", (language) => {
    const words = dictionaries[language];
    for (const said of [words.FolkOweUnsure, words.FolkOwingRest]) {
      expect(said).toContain(words.Collections);
      expect(said).not.toMatch(/full figure|the rest|الرقم الكامل|الباقي/);
    }
  });

  test("someone who owes and was removed is named, but is no button to a page that refuses them", () => {
    usual();
    server.answers[TOTALS] = totalsOf(2, {
      ...owes(400, 0), customers: 2,
      top: [{ customerId: id("Aida"), name: "Aida Synthetic", amount: 300, late: 0 }, { customerId: id("Gone"), name: "Gone Synthetic", amount: 100, late: 0 }],
    });
    openCustomers();
    const now = screen.getByRole("region", { name: /You have 2 customers\. 2 customers owe us/ });
    expect(now.textContent).toContain("Gone Synthetic");
    expect(within(now).getAllByRole("button").map((one) => one.textContent)).toEqual([expect.stringContaining("Aida Synthetic")]);
  });

  test("totals that failed say so, keep the names, and can be tried again", () => {
    usual();
    const right = server.answers[TOTALS];
    server.answers[TOTALS] = failed;
    const page = openCustomers();
    expect(text()).toContain("we do not know who owes us");
    expect(rowOf("Aida")).toBeTruthy();
    page.changed(() => { server.answers[TOTALS] = right; });
    press("Try again");
    expect(text()).toContain("One customer owes us");
  });
});

describe("one customer in the list", () => {
  test("shows how to reach them, their deal and what they owe", () => {
    usual();
    openCustomers();
    const row = rowOf("Aida") as HTMLElement;
    expect(within(row).getByRole("link", { name: /^Call .*0790000001$/ }).getAttribute("href")).toBe("tel:0790000001");
    expect(within(row).getByRole("link", { name: /^WhatsApp to/ }).getAttribute("href")).toContain("962790000001");
    expect(within(row).getByRole("link", { name: /2020 Synthetic Car/ }).getAttribute("href")).toBe(`/${ORG}/sales/sale-1/deal`);
    expect(row.textContent).toMatch(/300.*owes us.*120.*of it is late/);
    expect(rowOf("Basel")?.textContent).toContain("Owes nothing");
  });

  test("a financed deal opens on its own address", () => {
    usual();
    const application = openDeal({ kind: "APPLICATION", id: "app-1" as Id<"financeApplications">, vehicle: null, dealNumber: undefined });
    server.answers[FACTS] = factsOf({ Aida: { deal: application } });
    openCustomers();
    expect(within(rowOf("Aida") as HTMLElement).getByRole("link", { name: "Open deal" }).getAttribute("href")).toBe(`/${ORG}/applications/app-1/deal`);
  });

  test("whoever is still being looked up, was left out, or was not wholly read never reads as owing nothing", () => {
    usual();
    server.answers[FACTS] = () => undefined;
    const page = openCustomers();
    expect(text()).not.toMatch(/Owes nothing|Could not check/);
    page.changed(() => { server.answers[FACTS] = factsOf({ Basel: { owed: owes(0, 0, false), deal: { ...noDeal!, complete: false } } }); });
    for (const name of ["Aida", "Basel"]) {
      expect(rowOf(name)?.textContent).toContain("Could not check what is owed");
      expect(rowOf(name)?.textContent).toContain("Could not check their deals");
    }
    expect(text()).not.toContain("Owes nothing");
  });

  test("a figure that was not wholly read is not shown, nor called late or not late", () => {
    usual();
    server.answers[FACTS] = factsOf({ Aida: { owed: owes(300, 300, false), deal: noDeal } });
    openCustomers();
    expect(rowOf("Aida")?.textContent).toContain("Could not check what is owed");
    expect(rowOf("Aida")?.textContent).not.toMatch(/300|owes us|late/);
  });

  test("a failed look-up keeps the names, says so, and can be tried again", () => {
    usual();
    const right = server.answers[FACTS];
    server.answers[FACTS] = failed;
    const page = openCustomers();
    expect(text()).toContain("What some customers owe or have open could not be checked.");
    expect(rowOf("Basel")?.textContent).toContain("Could not check what is owed");
    page.changed(() => { server.answers[FACTS] = right; });
    press("Try again");
    expect(rowOf("Basel")?.textContent).toContain("Owes nothing");
  });

  test("an answer stays in view while it is read again", () => {
    usual();
    const page = openCustomers();
    page.changed(() => { server.answers[FACTS] = () => undefined; server.answers[TOTALS] = () => undefined; });
    expect(rowOf("Basel")?.textContent).toContain("Owes nothing");
    expect(text()).toContain("One customer owes us");
  });

  test("without a phone it says so and offers no call or WhatsApp", () => {
    usual();
    server.list.results = [customer("Aida", { phone: undefined })];
    openCustomers();
    expect(rowOf("Aida")?.textContent).toContain("No phone number");
    expect(screen.queryByRole("link", { name: /^Call|^WhatsApp/ })).toBeNull();
  });
});

describe("what each person may see", () => {
  test("without the money permission there is no debt, total or lateness, and no filter for them", () => {
    usual();
    server.permissions = ALL.filter((one) => one !== "view:finance");
    // The server leaves the money out too. Here it does not, so the page's own check is what is tested.
    openCustomers();
    expect(text()).not.toMatch(/owe|late|300|120/i);
    expect(screen.queryByRole("link", { name: "Follow up the money" })).toBeNull();
    expect(rowOf("Aida")?.textContent).toContain("2020 Synthetic Car");
    expect(button("Open deal")).toBeTruthy();
  });

  test("money withdrawn while the page is open leaves with it, the chosen filter too", () => {
    usual();
    const page = openCustomers();
    press("Owe us");
    page.changed(() => { server.permissions = ALL.filter((one) => one !== "view:finance"); });
    expect(text()).not.toMatch(/owe|late|300|120/i);
    expect(rowNames()).toEqual(["Aida", "Basel"]);
  });

  test("without the sales permission there is no deal and no filter for it", () => {
    usual();
    server.permissions = ALL.filter((one) => one !== "view:sales");
    openCustomers();
    expect(text()).not.toMatch(/Synthetic Car|deal/i);
  });

  test("with neither, nobody is asked about", () => {
    usual();
    server.permissions = ["view:customers"];
    openCustomers();
    expect(asked(FACTS)).toEqual([]);
    expect(screen.getAllByRole("button").map((one) => one.textContent)).toEqual(["All", "No phone", "Aida Synthetic", "Basel Synthetic"]);
  });

  test("each of add, edit and remove needs its own permission", async () => {
    usual();
    server.permissions = ["view:customers", "edit:customers"];
    const page = openCustomers();
    expect(screen.queryByRole("button", { name: "Add Customer" })).toBeNull();
    expect(screen.queryByRole("button", { name: "From an Excel file" })).toBeNull();
    const menu = () => fireEvent.keyDown(screen.getAllByRole("button", { name: /^More for/ })[0], { key: "Enter" });
    menu();
    expect((await screen.findAllByRole("menuitem")).map((one) => one.textContent)).toEqual(["Edit"]);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    page.changed(() => { server.permissions = ["view:customers", "delete:customers"]; });
    menu();
    expect((await screen.findAllByRole("menuitem")).map((one) => one.textContent)).toEqual(["Remove"]);
  });
});

describe("finding someone", () => {
  /** Types and waits out the pause. */
  function find(words: string) {
    type(SEARCH, words);
    act(() => { vi.advanceTimersByTime(300); });
  }
  beforeEach(() => { vi.useFakeTimers(); });

  test("asks the server, not only the page read so far", () => {
    usual();
    server.answers["customers:search"] = () => [customer("Faraway")];
    openCustomers();
    find("Fa");
    expect(asked("customers:search")).toEqual([{ orgId: ORG, search: "Fa" }]);
    expect(rowNames()).toEqual(["Faraway"]);
    expect(text()).toContain("Found one customer.");
    press("Clear search");
    expect(screen.getByLabelText<HTMLInputElement>(SEARCH).value).toBe("");
    expect(screen.queryByRole("button", { name: "Clear search" })).toBeNull();
    expect(rowNames()).toEqual(["Aida", "Basel"]);
  });

  test("a whole name finds its customer when fifty others have the same first name", () => {
    usual();
    const mohammads = Array.from({ length: 50 }, (_, at) => customer(`M${at}`, { firstName: "Mohammad", lastName: "Haddad" }));
    const wanted = customer("Wanted", { firstName: "Mohammad", lastName: "Khatib" });
    server.answers["customers:search"] = ({ search }) => {
      if (search === "Khatib") return [customer("Other", { firstName: "Rana", lastName: "Khatib" }), wanted];
      return search === "Mohammad" || search === "Mohammad Khatib" ? mohammads : [];
    };
    openCustomers();
    find("Mohammad");
    expect(asked("customers:search")).toEqual([{ orgId: ORG, search: "Mohammad" }]);
    find("Mohammad Khatib");
    expect(asked("customers:search").at(-1)).toEqual({ orgId: ORG, search: "Khatib" });
    expect(rowNames()).toEqual(["Wanted", ...mohammads.slice(0, -1).map(({ _id }) => _id)]);
    expect(screen.getByTestId("customers-results").dataset.customersStatus).toBe("CanLoadMore");
  });

  test("one letter is not searched, and the page says why", () => {
    usual();
    openCustomers();
    find("F");
    expect(asked("customers:search")).toEqual([]);
    expect(text()).toContain("Write two letters or more.");
  });

  test("nobody found is said only once the server answered, and a failure is not nobody", () => {
    usual();
    server.answers["customers:search"] = () => undefined;
    const page = openCustomers();
    const status = () => screen.getByTestId("customers-results").dataset.customersStatus;
    find("Zz");
    expect(text()).not.toContain("Not found by this word.");
    expect(status()).toBe("LoadingFirstPage");
    page.changed(() => { server.answers["customers:search"] = () => []; });
    expect(text()).toContain("Not found by this word.");
    expect(status()).toBe("Exhausted");
    server.answers["customers:search"] = failed;
    find("Zzz");
    expect(text()).toContain("The search did not work.");
    expect(text()).not.toContain("Not found by this word.");
    expect(status()).toBe("Failed");
    page.changed(() => { server.answers["customers:search"] = () => [customer("Zzz")]; });
    press("Try again");
    expect(rowNames()).toEqual(["Zzz"]);
  });

  test("as many as the server returns at most are said to be only the first", () => {
    usual();
    server.answers["customers:search"] = () => Array.from({ length: 50 }, (_, at) => customer(`F${at}`));
    openCustomers();
    find("Fa");
    expect(text()).toContain("These are the first 50.");
    // The server answers about 25 customers in one read.
    expect(asked(FACTS).slice(-2).map(({ customerIds }) => (customerIds as string[]).length)).toEqual([25, 25]);
    expect(screen.getByTestId("customers-results").dataset.customersStatus).toBe("CanLoadMore");
    press("No phone");
    expect(text()).toContain("These are the first 50.");
  });
});

describe("the filters", () => {
  test("keep who they name, among those looked at, and count who could not be checked", () => {
    usual();
    server.list = { results: [customer("Aida"), customer("Basel", { phone: undefined }), customer("Camil")], status: "CanLoadMore" };
    openCustomers();
    press("Open deal");
    expect(button("Open deal").getAttribute("aria-pressed")).toBe("true");
    expect(rowNames()).toEqual(["Aida"]);
    expect(text()).toContain("Out of the 3 customers we looked at. One of them could not be checked, and is not shown.");
    press("Look at more customers");
    expect(server.loadMore).toHaveBeenCalledWith(25);
    press("No phone");
    expect(rowNames()).toEqual(["Basel"]);
  });

  test("none is said only after everyone was looked up", () => {
    usual();
    server.answers[FACTS] = () => undefined;
    const page = openCustomers();
    press("Open deal");
    expect(text()).not.toContain("None of these.");
    page.changed(() => { server.answers[FACTS] = factsOf({ Aida: { deal: noDeal }, Basel: { deal: noDeal } }); });
    expect(text()).toContain("None of these.");
  });

  test("Owe us lists everyone the totals name, even past the list or after they were removed", () => {
    usual();
    server.answers[TOTALS] = totalsOf(80, { ...owes(2000, 40), customers: 60, top: top(17) });
    server.answers["customers:get"] = ({ customerId }) => (customerId === "D1" ? failed() : customer(String(customerId)));
    openCustomers();
    expect(screen.queryByRole("button", { name: "Show everyone who owes us" })).toBeNull();
    press("Show 17 of the 60 who owe us");
    const debtors = top(17).map(({ customerId }) => customerId);
    expect(rowNames()).toEqual(debtors.slice(0, 15));
    expect(text()).toContain("These are 17 of the 60 who owe us, the most late first.");
    const link = screen.getByRole("link", { name: "To follow up, open accounting, then Collections" });
    expect(link.getAttribute("href")).toContain("section=receivables");
    expect(rowOf("Debtor 1")?.textContent).toMatch(/Their details could not be opened\..*100.*owes us/);
    press("Show more");
    expect(rowNames()).toEqual(debtors);
  });

  test("Owe us over totals that are only a part judges the customers read so far one by one", () => {
    usual();
    server.answers[TOTALS] = totalsOf(2, { ...owes(100, 0, false), customers: 1, top: top(1) });
    const page = openCustomers();
    press("Owe us");
    expect(rowNames()).toEqual(["Aida"]);
    expect(text()).toContain("Out of the 2 customers we looked at.");
    expect(text()).not.toMatch(/Nobody owes|Debtor/);
    page.changed(() => { server.answers[TOTALS] = totalsOf(2, { complete: true }); });
    expect(text()).toContain("Nobody owes us anything.");
  });
});

describe("the book", () => {
  test("shows more of it, and says how much is in view", () => {
    usual();
    server.list.status = "CanLoadMore";
    const page = openCustomers();
    page.changed(() => { server.answers[TOTALS] = totalsOf(90, { complete: true }); });
    expect(text()).toContain("Showing 2 of 90.");
    press("Show more");
    expect(server.loadMore).toHaveBeenCalledWith(25);
  });

  test("is called empty only at its end", () => {
    server.list = { results: [], status: "LoadingFirstPage" };
    const page = openCustomers();
    expect(text()).not.toContain("The customer book is empty");
    page.changed(() => { server.list.status = "CanLoadMore"; });
    expect(text()).not.toContain("The customer book is empty");
    page.changed(() => { server.list.status = "Exhausted"; });
    expect(text()).toContain("The customer book is empty");
    expect(screen.getAllByRole("button", { name: "Add Customer" })).toHaveLength(1);
  });

  test("that could not be opened says so, never that it is empty, and can be tried again", () => {
    usual();
    const { results } = server.list;
    server.list.results = failed();
    openCustomers();
    expect(text()).toContain("The customers could not be opened.");
    expect(text()).not.toContain("The customer book is empty");
    server.list.results = results;
    press("Try again");
    expect(rowNames()).toEqual(["Aida", "Basel"]);
  });
});

describe("a link that names a customer", () => {
  test("marks them in the list", () => {
    usual();
    server.address = "highlightId=Basel";
    openCustomers();
    expect(rowOf("Basel")?.className).toContain("outline-(--show-amber)");
    expect(asked("customers:get")).toEqual([]);
  });

  test("brings them to the top when the pages read so far do not hold them", () => {
    usual();
    server.address = "highlightId=Faraway";
    server.answers["customers:get"] = () => customer("Faraway");
    openCustomers();
    expect(rowNames()).toEqual(["Faraway", "Aida", "Basel"]);
    expect(rowOf("Faraway")?.className).toContain("outline-(--show-amber)");
  });

  test("that does not open says so and keeps the list", () => {
    usual();
    server.address = "highlightId=Gone";
    server.answers["customers:get"] = failed;
    openCustomers();
    expect(text()).toContain("We could not open the customer in this link.");
    expect(rowNames()).toEqual(["Aida", "Basel"]);
  });
});

describe("the day that late is about", () => {
  const times = () => asked(TOTALS).length;
  const wait = (minutes: number) => act(() => { vi.advanceTimersByTime(minutes * 60_000); });
  /** Reads asked from now on do not answer. */
  const silent = () => Object.assign(server.answers, { [TOTALS]: () => undefined, [FACTS]: () => undefined });
  function expectShown(shown: boolean) {
    expect(text().includes("One customer owes us")).toBe(shown);
    expect(rowOf("Basel")?.textContent?.includes("Owes nothing")).toBe(shown);
    expect(text()).not.toMatch(/could not/i);
  }
  // 23:20 in Amman.
  beforeEach(() => { vi.useFakeTimers({ now: Date.UTC(2026, 11, 24, 20, 20) }); });

  test("starts at the dealership's own midnight, is asked about once, and does not show yesterday's answers", () => {
    usual();
    server.answers["orgSettings:get"] = () => ({ timezone: "Asia/Amman" });
    const page = openCustomers();
    silent();
    wait(35);
    expect(times()).toBe(1);
    expectShown(true);
    wait(10);
    expect(times()).toBe(2);
    expectShown(false);
    page.changed(usual);
    expectShown(true);
  });

  test("for someone who may not read the settings, is this device's, asked about every quarter of an hour", () => {
    // The clock of the tests brings its own Intl, whose prototype no formatter uses. The device's is replaced instead.
    vi.useRealTimers();
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({ timeZone: "Asia/Amman" } as Intl.ResolvedDateTimeFormatOptions);
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 24, 20, 20) });
    usual();
    openCustomers();
    silent();
    wait(15);
    expect(times()).toBe(2);
    // Still the same day, so the last answer stays in view while it is read again.
    expectShown(true);
    wait(15);
    wait(15);
    expect(times()).toBe(4);
    expectShown(false);
  });

  test("a read that failed is tried again at the next moment", () => {
    usual();
    const right = { ...server.answers };
    Object.assign(server.answers, { [TOTALS]: failed, [FACTS]: failed });
    openCustomers();
    expect(text()).toContain("we do not know who owes us");
    Object.assign(server.answers, right);
    wait(15);
    expectShown(true);
  });
});
