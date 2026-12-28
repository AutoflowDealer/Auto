import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { screen } from "@testing-library/react";
import { dictionaries } from "@/lib/i18n/dictionaries";
import { account, asked, AT, BALANCES, list, resetServer, server, side } from "./__fixtures__/suppliersServer";
import { leadOfList, openBalances, text, textOf } from "./__fixtures__/openSuppliers";

vi.mock("convex/react", async () => (await import("./__fixtures__/suppliersServer")).convexReact);
vi.mock("next/navigation", async () => (await import("./__fixtures__/suppliersServer")).nextNavigation);

type Locale = "en" | "ar";
let locale: Locale = "en";
const wordsIn = (one: Locale) => dictionaries[one] as Record<string, string>;
const openIn = (one: Locale) => {
  locale = one;
  return openBalances();
};
const bothSides = side({
  payableMinor: 5_500_001, receivableMinor: 3_200_000, netMinor: -2_300_001, overduePayableMinor: 5_500_001,
  overdueReceivableMinor: 200_000, disputedPayableMinor: 5_500_001, oldestDueDate: "2026-11-06",
});

beforeEach(() => {
  resetServer();
  locale = "en";
  vi.useFakeTimers({ now: AT, toFake: ["Date"] });
  vi.stubGlobal("localStorage", { getItem: () => locale, setItem: () => {}, removeItem: () => {} });
  // React reports every read that fails in these tests.
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("SCRUM-929 supplier balances screen", () => {
  test.each(["en", "ar"] as const)("%s displays exact currency amounts, direction and statement links", (one) => {
    const words = wordsIn(one);
    list([], [account("Bloom", [bothSides])]);
    openIn(one);
    const link = screen.getByRole("link", { name: "Bloom" });
    expect(link.getAttribute("href")).toBe("/org-a/suppliers/bloom");
    const row = textOf(link.closest("li"));
    // Each amount follows its own direction, exact to the last fils.
    expect(row).toMatch(new RegExp(`${words.SupOwe} 5,500\\.001`));
    expect(row).toMatch(new RegExp(`${words.SupOwed} 3,200`));
    // The two are different accounts, so their difference is shown nowhere.
    expect(text()).not.toContain("2,300.001");
    expect(document.querySelector('[dir="rtl"]') !== null || document.documentElement.dir === "rtl").toBe(one === "ar");
  });

  test.each(["en", "ar"] as const)("%s empty and partial are distinct", (one) => {
    const words = wordsIn(one);
    list([], [account("Bloom")]);
    const view = openIn(one);
    expect(leadOfList()).toContain(words.SupOweNobody);
    expect(text()).toContain(words.SupNoneOwe);
    view.changed(() => list([], [account("Bloom", [], false)]));
    expect(leadOfList()).toContain(words.SupNoneSoFar);
    expect(text()).not.toContain(words.SupNoneOwe);
    expect(text()).toContain(words.SupNoneHere);
    expect(text()).not.toMatch(/5,500/);
  });

  test("loading is announced", () => {
    server.answers[BALANCES] = () => undefined;
    openBalances();
    expect(screen.getAllByRole("status").map((one) => one.textContent)).toContain(dictionaries.en.SupChecking);
  });

  test.each(["en", "ar"] as const)("%s withheld skips the cost query", (one) => {
    server.permissions = ["view:finance"];
    openIn(one);
    expect(screen.getByText(wordsIn(one).SupWithheld)).toBeTruthy();
    expect(asked(BALANCES)).toEqual([]);
  });

  test("a plan without accounting skips the report and shows its existing gate", () => {
    server.answers["subscriptions:getMySubscription"] = () => ({ planDetails: { gates: { accounting: false } } });
    openBalances();
    expect(screen.getByText(dictionaries.en.SuppliersStmtPlanGate)).toBeTruthy();
    expect(asked(BALANCES)).toEqual([]);
  });

  test("a read error shows a clean error state", () => {
    server.answers[BALANCES] = () => new Error("Technical database detail");
    openBalances();
    expect(screen.getByRole("alert").textContent).toContain(dictionaries.en.SupCouldNot);
    expect(document.body.textContent).not.toContain("Technical database detail");
  });
});
