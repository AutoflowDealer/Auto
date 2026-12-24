import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Id } from "@/convex/_generated/dataModel";
import {
  ALL, asked, customer, factsOf, id, noDeal, openDeal, ORG, owes, resetServer, server, totalsOf,
} from "@/test-utils/customersServer";
import { button, openCustomers, press, rowNames, rowOf, type } from "@/test-utils/openCustomers";

vi.mock("convex/react", async () => (await import("@/test-utils/customersServer")).convexReact);
vi.mock("next/navigation", async () => (await import("@/test-utils/customersServer")).nextNavigation);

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
    expect(now.textContent).toContain("One of them owes us");
    expect(now.textContent).toMatch(/Needed now: .*120.* is late/);
    expect(within(now).getByRole("link", { name: "Follow up the money" }).getAttribute("href")).toContain(`/${ORG}/`);
    fireEvent.click(within(now).getByRole("button", { name: /Aida Synthetic/ }));
    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  test("while the totals are pending, nobody is said to owe or not to owe", () => {
    usual();
    server.answers[TOTALS] = () => undefined;
    openCustomers();
    expect(text()).not.toMatch(/None of them owes|Nothing is needed|Needed now|Nothing is late/);
    expect(screen.queryByRole("button", { name: "Owe us" })).toBeNull();
    expect(rowOf("Aida")).toBeTruthy();
  });

  test("nobody owes: nothing is needed, and only when every amount was read", () => {
    usual();
    server.answers[TOTALS] = totalsOf(2, { complete: true });
    const page = openCustomers();
    expect(text()).toContain("Nothing is needed now");
    expect(text()).toContain("None of them owes us anything.");
    page.changed(() => { server.answers[TOTALS] = totalsOf(2, { complete: false }); });
    expect(text()).not.toContain("Nothing is needed now");
    expect(text()).toContain("Some amounts could not be checked");
  });

  test("totals that could not all be read are said to be at least that much", () => {
    usual();
    server.answers[TOTALS] = totalsOf(9, { ...owes(500, 0, false), customers: 3, top: top(3) });
    openCustomers();
    expect(text()).toContain("At least 3 of them owe us");
    expect(text()).toContain("Not everything could be checked");
    expect(text()).not.toContain("Nothing is late");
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
    expect(text()).toContain("One of them owes us");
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

  test("a figure that was not wholly read is said to be at least that much", () => {
    usual();
    server.answers[FACTS] = factsOf({ Aida: { owed: owes(300, 0, false), deal: noDeal } });
    openCustomers();
    expect(rowOf("Aida")?.textContent).toContain("owes us at least");
    expect(rowOf("Aida")?.textContent).not.toContain("Not late");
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
    expect(text()).toContain("One of them owes us");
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
    find("");
    expect(rowNames()).toEqual(["Aida", "Basel"]);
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
    expect(text()).not.toContain("Nobody by this name or number.");
    expect(status()).toBe("LoadingFirstPage");
    page.changed(() => { server.answers["customers:search"] = () => []; });
    expect(text()).toContain("Nobody by this name or number.");
    expect(status()).toBe("Exhausted");
    server.answers["customers:search"] = failed;
    find("Zzz");
    expect(text()).toContain("The search did not work.");
    expect(text()).not.toContain("Nobody by this name or number.");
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
    press("Show everyone who owes us");
    expect(rowNames()).toHaveLength(15);
    expect(text()).toContain("These are the 17 we know of who are the most late. 60 owe us in all.");
    expect(rowOf("Debtor 1")?.textContent).toMatch(/Their details could not be opened\..*100.*owes us/);
    press("Show more");
    expect(rowNames()).toHaveLength(17);
  });

  test("Owe us with nobody in it does not say nobody when some amounts were not read", () => {
    usual();
    server.answers[TOTALS] = totalsOf(2, { complete: false });
    const page = openCustomers();
    press("Owe us");
    expect(text()).toContain("We found nobody who owes us, but some amounts could not be checked.");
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

test("late is asked about once a day, by the dealership's own midnight", () => {
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 24, 20, 30) });
  usual();
  server.answers["orgSettings:get"] = () => ({ timezone: "Asia/Amman" });
  openCustomers();
  // 23:30 in Amman, then 23:50, then past midnight there.
  const days = () => asked(TOTALS).length;
  expect(days()).toBe(1);
  act(() => { vi.advanceTimersByTime(20 * 60_000); });
  expect(days()).toBe(1);
  act(() => { vi.advanceTimersByTime(20 * 60_000); });
  expect(days()).toBe(2);
});
